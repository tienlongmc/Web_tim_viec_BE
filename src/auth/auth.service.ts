import { BadRequestException, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { CookieOptions, Response } from 'express';
import { randomBytes, randomUUID } from 'crypto';
import { UsersService } from 'src/users/users.service';
import { IUser } from 'src/users/user.interface';
import { CodeAuthDto, RegisterUserDto } from 'src/users/dto/create-user.dto';
import { RolesService } from 'src/roles/roles.service';
import { SessionState, TokenService } from './token.service';

export const REFRESH_COOKIE = 'refresh_token';

const MSG_INVALID = 'Refresh token không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại.';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private usersService: UsersService,
    private jwtService: JwtService,
    private configService: ConfigService,
    private rolesService: RolesService,
    private tokens: TokenService,
  ) {}

  // ---------------- cookie ----------------
  /**
   * Cookie refresh_token: luôn httpOnly.
   *  - production: Secure + SameSite=None (FE khác domain vẫn gửi được); đổi bằng COOKIE_SAMESITE/COOKIE_SECURE.
   *  - dev/test (http://localhost): Secure=false + SameSite=Lax.
   */
  cookieOptions(maxAgeMs?: number): CookieOptions {
    const isProd = this.configService.get('NODE_ENV') === 'production';
    const secureEnv = (this.configService.get<string>('COOKIE_SECURE') || '').toLowerCase();
    let sameSite = (this.configService.get<string>('COOKIE_SAMESITE') || (isProd ? 'none' : 'lax')).toLowerCase();
    if (!['lax', 'strict', 'none'].includes(sameSite)) sameSite = isProd ? 'none' : 'lax';
    let secure = secureEnv === 'true' ? true : secureEnv === 'false' ? false : isProd;
    if (sameSite === 'none') secure = true; // trình duyệt bắt buộc SameSite=None phải đi kèm Secure
    const opts: CookieOptions = {
      httpOnly: true,
      secure,
      sameSite: sameSite as 'lax' | 'strict' | 'none',
      path: '/',
      domain: this.configService.get<string>('COOKIE_DOMAIN') || undefined,
    };
    if (maxAgeMs !== undefined) opts.maxAge = Math.max(0, Math.floor(maxAgeMs));
    return opts;
  }

  private setRefreshCookie(res: Response, userId: string, session: SessionState) {
    const token = this.tokens.signRefresh(userId, session);
    res.cookie(REFRESH_COOKIE, token, this.cookieOptions(new Date(session.expiresAt).getTime() - Date.now()));
  }

  clearRefreshCookie(res: Response) {
    res.clearCookie(REFRESH_COOKIE, this.cookieOptions());
  }

  // ---------------- đăng nhập ----------------
  async validateUser(username: string, pass: string): Promise<any> {
    if (!username || !pass) return null;
    const user: any = await this.usersService.findOneByUsername(username);
    const ok = await this.usersService.isValidPassword(pass, user?.password);
    if (!user || !ok) return null;
    delete user.password;
    return user;
  }

  /** Nội dung access token. FE cũ giải mã token để đọc role.name và company nên phải giữ các trường này. */
  private accessPayload(user: any, sid?: string) {
    const role = user.role ? { _id: user.role._id?.toString(), name: user.role.name } : undefined;
    return {
      sub: user._id?.toString(),
      iss: 'from server',
      _id: user._id?.toString(),
      name: user.name,
      email: user.email,
      role,
      company: user.company,
      isActive: user.isActive,
      age: user.age,
      address: user.address,
      avatar: user.avatar,
      sid,
    };
  }

  private async buildUserResponse(user: any, sid?: string) {
    const permissions = await this.rolesService.getPermissionsCached(user.role?._id?.toString());
    const payload = this.accessPayload(user, sid);
    return {
      access_token: this.jwtService.sign(payload),
      user: {
        _id: payload._id,
        name: user.name,
        email: user.email,
        role: payload.role,
        company: user.company,
        permissions,
        isActive: user.isActive,
        age: user.age,
        address: user.address,
        avatar: user.avatar,
        connected: user.connected ?? [],
      },
    };
  }

  private newSession(userAgent?: string) {
    const now = new Date();
    return {
      sid: randomUUID(),
      n: 0,
      rotatedAt: now,
      expiresAt: new Date(now.getTime() + this.tokens.refreshTtlMs()),
      createdAt: now,
      userAgent: typeof userAgent === 'string' ? userAgent.slice(0, 200) : undefined,
    };
  }

  /** Tạo phiên mới (mỗi thiết bị một phiên), đặt cookie refresh_token, trả access token + thông tin user. */
  async login(user: any, response: Response, userAgent?: string) {
    const userId = user._id.toString();
    const session = this.newSession(userAgent);
    await this.usersService.createSession(userId, session);
    this.setRefreshCookie(response, userId, session);
    return this.buildUserResponse(user, session.sid);
  }

  async register(dto: RegisterUserDto) {
    const newUser = await this.usersService.register(dto);
    return { _id: newUser?._id, createdAt: newUser?.createdAt };
  }

  async checkcode(dto: CodeAuthDto) {
    const user = await this.usersService.handleActive(dto);
    return { _id: user?._id, createdAt: user?.createdAt };
  }

  /**
   * GET /auth/refresh: cấp access token mới từ cookie refresh_token và XOAY VÒNG refresh token.
   *  - Mọi lỗi trả 400 (không phải 401) để interceptor của FE không gọi refresh lặp vô hạn.
   *  - Token ngay trước token hiện hành, trong thời gian ân hạn => trả lại đúng token hiện hành
   *    (nhiều tab / nhiều request cùng lúc không bị đăng xuất).
   *  - Token cũ hơn bị dùng lại => coi như bị lộ, huỷ phiên đó.
   */
  async processNewToken(refreshToken: string | undefined, response: Response, userAgent?: string) {
    if (!refreshToken) {
      throw new BadRequestException('Không có refresh token. Vui lòng đăng nhập.');
    }
    const invalid = (msg = MSG_INVALID) => {
      this.clearRefreshCookie(response);
      return new BadRequestException(msg);
    };

    const payload = this.tokens.verifyRefresh(refreshToken);
    const userId = payload?._id?.toString();
    if (!payload || !userId) throw invalid();

    const user: any = await this.usersService.findForRefresh(userId);
    if (!user || user.isActive === false) throw invalid();

    // ----- Token dạng cũ (bản trước lưu nguyên token trong DB): chuyển sang phiên mới một lần -----
    if (!payload.sid) {
      if (!user.refreshToken || user.refreshToken !== refreshToken) throw invalid();
      const session = this.newSession(userAgent);
      await this.usersService.migrateLegacySession(userId, session);
      this.setRefreshCookie(response, userId, session);
      return this.buildUserResponse(user, session.sid);
    }

    const now = Date.now();
    const findSession = (u: any): SessionState | undefined =>
      (u?.refreshSessions || []).find((s: SessionState) => s.sid === payload.sid);

    let session = findSession(user);
    if (!session || new Date(session.expiresAt).getTime() <= now) throw invalid();

    if (payload.n === session.n) {
      const age = now - new Date(session.rotatedAt).getTime();
      if (age < this.tokens.minRotateIntervalMs()) {
        // Token vừa được cấp: không xoay tiếp, chỉ cấp access token mới
        this.setRefreshCookie(response, userId, session);
        return this.buildUserResponse(user, session.sid);
      }
      const next: SessionState = {
        sid: session.sid,
        n: session.n + 1,
        rotatedAt: new Date(now),
        expiresAt: new Date(now + this.tokens.refreshTtlMs()),
      };
      const rotated = await this.usersService.rotateSession(userId, session.sid, session.n, next);
      if (rotated) {
        this.setRefreshCookie(response, userId, next);
        return this.buildUserResponse(user, session.sid);
      }
      // Một request khác vừa xoay trước: đọc lại trạng thái phiên
      session = findSession(await this.usersService.findForRefresh(userId));
      if (!session) throw invalid();
    }

    const inGrace =
      payload.n === session.n - 1 &&
      Date.now() - new Date(session.rotatedAt).getTime() <= this.tokens.reuseGraceMs();
    if (inGrace || payload.n === session.n) {
      this.setRefreshCookie(response, userId, session); // hội tụ về token hiện hành
      return this.buildUserResponse(user, session.sid);
    }

    this.logger.warn(`Refresh token cũ bị dùng lại (user ${userId}), huỷ phiên`);
    await this.usersService.removeSession(userId, session.sid);
    throw invalid('Phiên đăng nhập đã hết hiệu lực. Vui lòng đăng nhập lại.');
  }

  /** Đăng xuất thiết bị hiện tại: xác định phiên qua cookie (ưu tiên) hoặc access token. Luôn xoá cookie. */
  async logout(response: Response, user?: IUser & { sid?: string }, refreshToken?: string) {
    const payload = this.tokens.verifyRefresh(refreshToken);
    const userId = payload?._id?.toString() || user?._id?.toString();
    const sid = payload?.sid || user?.sid;
    if (userId) {
      if (sid) await this.usersService.removeSession(userId, sid);
      else await this.usersService.clearLegacyRefresh(userId);
    }
    this.clearRefreshCookie(response);
    return 'ok';
  }

  async getAccount(user: IUser & { sid?: string }) {
    const [permissions, full] = await Promise.all([
      this.rolesService.getPermissionsCached(user.role?._id),
      this.usersService.findOne(user._id),
    ]);
    if (!full) throw new UnauthorizedException('Tài khoản không còn tồn tại');
    const { sid: _sid, ...jwtUser } = user;
    return {
      user: {
        ...jwtUser,
        name: full.name ?? user.name,
        avatar: full.avatar ?? user.avatar,
        age: full.age ?? user.age,
        address: full.address ?? user.address,
        company: full.company ?? user.company,
        isActive: full.isActive,
        permissions,
        connected: full.connected ?? [],
      },
    };
  }

  /** Đăng nhập Google: email đã được Google xác minh => tài khoản kích hoạt sẵn, không cần mã. */
  async validateGoogleUser(profile: { email: string; name: string; avatar?: string }) {
    const existing: any = await this.usersService.findOneByUsername(profile.email);
    if (existing) {
      if (existing.isActive === false) await this.usersService.activate(existing._id.toString());
      delete existing.password;
      return { ...existing, isActive: true };
    }
    await this.usersService.register(
      {
        email: profile.email,
        name: profile.name || profile.email,
        password: randomBytes(24).toString('base64url'), // không ai biết; người dùng đặt lại qua "quên mật khẩu" nếu cần
        age: undefined,
        gender: 'Not specified',
        address: '',
        avatar: profile.avatar || '',
      } as RegisterUserDto,
      { activated: true },
    );
    const created: any = await this.usersService.findOneByUsername(profile.email);
    if (created) delete created.password;
    return created;
  }
}
