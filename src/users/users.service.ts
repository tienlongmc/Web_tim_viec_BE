import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ConfigService } from '@nestjs/config';
import { MailerService } from '@nestjs-modules/mailer';
import mongoose, { Model } from 'mongoose';
import {
  comparePassword as compare,
  hashPassword as hash,
  hashPasswordSync as hashSync,
} from 'src/core/password.util';
import { randomInt } from 'crypto';
import { StreamChat } from 'stream-chat';
import { CodeAuthDto, CreateUserDto, RegisterUserDto } from './dto/create-user.dto';
import { ChangePasswordDto, UpdateProfileDto, UpdateUserDto } from './dto/update-user.dto';
import { RefreshSession, User as UserModel, UserDocument } from './schemas/user.schema';
import { IUser } from './user.interface';
import { Role, RoleDocument } from 'src/roles/schema/role.schema';
import { Job, JobDocument } from 'src/jobs/schema/job.schema';
import { buildListQuery, paginateMeta } from 'src/core/query.util';
import { RolesService } from 'src/roles/roles.service';
import { isAdmin, isHr } from 'src/auth/access.util';
import { USER_ROLE } from 'src/databases/sample';
import { SessionState } from 'src/auth/token.service';

const BCRYPT_ROUNDS = 10;
const ACTIVATION_TTL_MS = 24 * 60 * 60 * 1000; // mã kích hoạt: 24 giờ
const RESET_TTL_MS = 15 * 60 * 1000; // mã đặt lại mật khẩu: 15 phút
const MAX_CODE_ATTEMPTS = 5; // sai 5 lần liên tiếp => khoá nhập mã 15 phút
const CODE_LOCK_MS = 15 * 60 * 1000;
const MAX_SESSIONS = 10; // số thiết bị đăng nhập đồng thời tối đa cho 1 tài khoản
const MAX_SAVED_JOBS = 500;
// Hash giả để so sánh khi email không tồn tại (chống dò email qua thời gian phản hồi)
const DUMMY_HASH = hashSync('dummy-password-for-timing', BCRYPT_ROUNDS);

/** Thông tin người khác được xem (danh sách chat cần tên, avatar, công ty). */
const PUBLIC_USER_FIELDS = '_id name avatar company';
const SELF_FIELDS: (keyof UpdateProfileDto)[] = [
  'name', 'age', 'gender', 'address', 'phone', 'avatar', 'skills',
  'experience', 'education', 'expectedSalary', 'cvs',
];
const ROLE_POPULATE = { path: 'role', select: { name: 1, _id: 1 } };

@Injectable()
export class UsersService {
  private readonly logger = new Logger(UsersService.name);
  private streamClient?: StreamChat;

  constructor(
    @InjectModel(UserModel.name) private userModel: Model<UserDocument>,
    @InjectModel(Role.name) private roleModel: Model<RoleDocument>,
    @InjectModel(Job.name) private jobModel: Model<JobDocument>,
    private readonly mailerService: MailerService,
    private readonly configService: ConfigService,
    private readonly rolesService: RolesService,
  ) {}

  // =====================================================================
  //  Tiện ích
  // =====================================================================
  getHashPassword(password: string) {
    return hash(password, BCRYPT_ROUNDS);
  }

  async isValidPassword(password: string, hashed?: string) {
    try {
      if (!password || !hashed) {
        await compare(password || 'x', DUMMY_HASH);
        return false;
      }
      return await compare(password, hashed);
    } catch {
      return false;
    }
  }

  private assertId(id: string, msg = 'User not found') {
    if (!mongoose.Types.ObjectId.isValid(id)) throw new NotFoundException(msg);
  }

  private genCode() {
    return String(randomInt(100000, 1000000));
  }

  private mailFrom() {
    return this.configService.get<string>('MAIL_FROM') || '"TOP HIKING JOB" <no-reply@example.com>';
  }

  /** Gửi mail không chặn request và không để lỗi SMTP làm sập tiến trình. */
  private sendCodeMail(to: string, name: string, code: string, kind: 'activate' | 'reset') {
    const context =
      kind === 'activate'
        ? {
            title: 'Kích hoạt tài khoản',
            intro: 'Cảm ơn bạn đã đăng ký. Hãy nhập mã dưới đây ở trang kích hoạt tài khoản:',
            expiresText: '24 giờ',
          }
        : {
            title: 'Đặt lại mật khẩu',
            intro: 'Bạn vừa yêu cầu đặt lại mật khẩu. Hãy nhập mã dưới đây để tạo mật khẩu mới:',
            expiresText: '15 phút',
          };
    this.mailerService
      .sendMail({
        to,
        from: this.mailFrom(),
        subject: `${context.title} - mã xác nhận`,
        template: 'register',
        context: { ...context, name: name || to, activationCode: code },
      })
      .catch((e) => this.logger.warn(`Gửi mail thất bại: ${e?.message}`));
  }

  private getStream(): StreamChat | undefined {
    const apiKey = this.configService.get<string>('STREAM_KEY');
    const apiSecret = this.configService.get<string>('STREAM_SECRET');
    if (!apiKey || !apiSecret) return undefined;
    if (!this.streamClient) this.streamClient = StreamChat.getInstance(apiKey, apiSecret);
    return this.streamClient;
  }

  private async hasPermission(user: IUser, method: string, apiPath: string) {
    if (!user) return false;
    if (isAdmin(user)) return true;
    const perms = await this.rolesService.getPermissionsCached(user.role?._id);
    return perms.some((p) => p.method === method && p.apiPath === apiPath);
  }

  // =====================================================================
  //  CRUD (quản trị)
  // =====================================================================
  async create(dto: CreateUserDto, user: IUser) {
    const { name, email, password, age, gender, address, role, company } = dto;
    if (await this.userModel.exists({ email })) {
      throw new BadRequestException(`Email ${email} đã tồn tại`);
    }
    return this.userModel.create({
      email,
      name,
      password: await this.getHashPassword(password),
      age,
      gender,
      address,
      role,
      company,
      isActive: true,
      createdBy: { _id: user._id, email: user.email },
    });
  }

  async findAll(qs: any) {
    const q = buildListQuery(qs, {
      defaultSort: { updatedAt: -1 },
      allowedPopulate: ['role'],
      forbiddenFields: ['savedJobs'],
      numericFields: ['age', 'expectedSalary'],
    });
    const [total, result] = await Promise.all([
      this.userModel.countDocuments(q.filter),
      this.userModel
        .find(q.filter)
        .sort(q.sort)
        .skip(q.skip)
        .limit(q.pageSize)
        .populate(q.population)
        .select(q.projection as any)
        .lean(),
    ]);
    return { meta: paginateMeta(q, total), result };
  }

  /** Dùng nội bộ: user (không có trường bí mật) kèm role {_id, name}. */
  async findOne(id: string) {
    if (!mongoose.Types.ObjectId.isValid(id)) return null;
    return this.userModel.findById(id).populate(ROLE_POPULATE).lean();
  }

  /** GET /users/:id — chính mình hoặc người có quyền quản lý user: đầy đủ; người khác: tên, avatar, công ty. */
  async findOneForRequester(id: string, requester: IUser) {
    this.assertId(id);
    const full =
      requester?._id?.toString() === id || (await this.hasPermission(requester, 'GET', '/api/v1/users'));
    const query = this.userModel.findById(id);
    if (full) query.populate(ROLE_POPULATE);
    else query.select(PUBLIC_USER_FIELDS);
    const user = await query.lean();
    if (!user) throw new NotFoundException('User not found');
    return user;
  }

  findOneByUsername(username: string) {
    return this.userModel
      .findOne({ email: String(username) })
      .select('+password')
      .populate({ path: 'role', select: { name: 1 } })
      .lean();
  }

  /**
   * PATCH /users/:id
   *  - Người dùng tự sửa mình: chỉ các trường hồ sơ (không đổi được email, role, company, mật khẩu).
   *  - Người có quyền PATCH /api/v1/users/:id (admin...): sửa được mọi trường, kể cả đặt lại mật khẩu.
   *  - `connected` (HR thêm ứng viên vào danh sách chat): chỉ admin/HR, và chỉ thêm cho chính mình.
   */
  async update(id: string, dto: UpdateUserDto, requester: IUser) {
    this.assertId(id);
    const isSelf = requester?._id?.toString() === id;
    const isManager = await this.hasPermission(requester, 'PATCH', '/api/v1/users/:id');
    if (!isSelf && !isManager) {
      throw new ForbiddenException('Bạn không có quyền sửa người dùng này');
    }

    const $set: Record<string, any> = {};
    const $unset: Record<string, any> = {};
    for (const key of SELF_FIELDS) if (dto[key] !== undefined && dto[key] !== null) $set[key] = dto[key];

    if (isManager) {
      if (dto.email) {
        const dup = await this.userModel.exists({ email: dto.email, _id: { $ne: id } });
        if (dup) throw new BadRequestException(`Email ${dto.email} đã tồn tại`);
        $set.email = dto.email;
      }
      if (dto.role) $set.role = dto.role;
      if (dto.company === null) $unset.company = 1;
      else if (dto.company) $set.company = { _id: dto.company._id, name: dto.company.name };
      if (dto.password) {
        $set.password = await this.getHashPassword(dto.password);
        // đổi mật khẩu hộ => đăng xuất mọi thiết bị của tài khoản đó
        $unset.refreshSessions = 1;
        $unset.refreshToken = 1;
      }
    }
    $set.updatedBy = { _id: requester._id, email: requester.email };

    const update: Record<string, any> = { $set };
    if (Object.keys($unset).length) update.$unset = $unset;

    let connected: string[] = [];
    if (isSelf && dto.connected?.length) {
      const canConnect =
        isAdmin(requester) || isHr(requester) || (await this.hasPermission(requester, 'GET', '/api/v1/resumes'));
      if (canConnect) {
        const ids = [...new Set(dto.connected.filter((c) => c !== id))];
        const existing = await this.userModel.find({ _id: { $in: ids } }).select('_id').lean();
        connected = existing.map((u) => u._id.toString());
        if (connected.length) update.$addToSet = { connected: { $each: connected } };
      }
    }

    const updated = await this.userModel.findByIdAndUpdate(id, update, { new: true }).populate(ROLE_POPULATE).lean();
    if (!updated) throw new NotFoundException('User not found');
    if (connected.length) {
      await this.userModel.updateMany({ _id: { $in: connected } }, { $addToSet: { connected: id } });
    }
    return updated;
  }

  async remove(id: string, requester: IUser) {
    this.assertId(id);
    if (requester?._id?.toString() === id) {
      throw new BadRequestException('Không thể tự xoá tài khoản đang đăng nhập');
    }
    const foundUser = await this.userModel.findById(id).select('email').lean();
    if (!foundUser) throw new NotFoundException('User not found');
    if (foundUser.email === 'admin@gmail.com') {
      throw new BadRequestException('Không thể xoá tài khoản admin');
    }
    const res = await this.userModel.deleteOne({ _id: id });
    await this.userModel.updateMany({ connected: id }, { $pull: { connected: new mongoose.Types.ObjectId(id) } });
    return res;
  }

  // =====================================================================
  //  Đăng ký / kích hoạt / quên mật khẩu
  // =====================================================================
  async register(dto: RegisterUserDto, opts: { activated?: boolean } = {}) {
    const { name, email, password, age, gender, address, avatar } = dto;
    if (await this.userModel.exists({ email })) {
      throw new BadRequestException(`Email ${email} đã tồn tại`);
    }
    const role = await this.roleModel.findOne({ name: USER_ROLE }).select('_id').lean();
    if (!role) throw new InternalServerErrorException(`Chưa có role ${USER_ROLE} trong hệ thống`);
    const code = this.genCode();
    const newUser = await this.userModel.create({
      name,
      email,
      password: await this.getHashPassword(password),
      age,
      gender,
      address,
      isActive: !!opts.activated,
      role: role._id,
      codeId: opts.activated ? undefined : code,
      codeExpiredAt: opts.activated ? undefined : new Date(Date.now() + ACTIVATION_TTL_MS),
      avatar,
    });

    if (!opts.activated) this.sendCodeMail(newUser.email, newUser.name, code, 'activate');

    const stream = this.getStream();
    if (stream) {
      stream
        .upsertUsers([{ id: newUser._id.toString(), name: newUser.name, image: newUser.avatar || '' }])
        .catch((e) => this.logger.warn(`Stream upsert lỗi: ${e?.message}`));
    }
    return newUser;
  }

  /** Ném lỗi nếu đang bị khoá nhập mã do sai quá nhiều lần. */
  private assertNotLocked(user: { codeLockedUntil?: Date }) {
    if (user.codeLockedUntil && new Date(user.codeLockedUntil).getTime() > Date.now()) {
      throw new BadRequestException('Bạn đã nhập sai mã quá nhiều lần. Vui lòng thử lại sau 15 phút.');
    }
  }

  /** Ghi nhận 1 lần nhập sai; đủ MAX_CODE_ATTEMPTS lần thì khoá 15 phút. */
  private async recordWrongCode(user: { _id: any; codeAttempts?: number }) {
    const attempts = (user.codeAttempts || 0) + 1;
    if (attempts >= MAX_CODE_ATTEMPTS) {
      await this.userModel.updateOne(
        { _id: user._id },
        { $set: { codeAttempts: 0, codeLockedUntil: new Date(Date.now() + CODE_LOCK_MS) } },
      );
    } else {
      await this.userModel.updateOne({ _id: user._id }, { $set: { codeAttempts: attempts } });
    }
  }

  async handleActive(data: CodeAuthDto) {
    const user = await this.userModel
      .findById(data._id)
      .select('+codeId +codeExpiredAt +codeAttempts +codeLockedUntil')
      .lean();
    if (!user) throw new BadRequestException('Mã code sai');
    if (user.isActive === true) return user; // đã kích hoạt từ trước
    this.assertNotLocked(user);
    if (user.codeExpiredAt && new Date(user.codeExpiredAt).getTime() < Date.now()) {
      throw new BadRequestException('Mã kích hoạt đã hết hạn. Vui lòng yêu cầu gửi lại mã.');
    }
    if (!user.codeId || String(user.codeId) !== String(data.code)) {
      await this.recordWrongCode(user);
      throw new BadRequestException('Mã code sai');
    }
    await this.activate(user._id.toString());
    return user;
  }

  activate(id: string) {
    return this.userModel.updateOne(
      { _id: id },
      {
        $set: { isActive: true, codeAttempts: 0 },
        $unset: { codeId: 1, codeExpiredAt: 1, codeLockedUntil: 1 },
      },
    );
  }

  /** Gửi lại mã kích hoạt. Luôn trả cùng một câu để không lộ email có tồn tại hay không. */
  async resendActivation(email: string) {
    const user = await this.userModel.findOne({ email }).select('_id name email isActive').lean();
    if (user && user.isActive !== true) {
      const code = this.genCode();
      await this.userModel.updateOne(
        { _id: user._id },
        {
          $set: { codeId: code, codeExpiredAt: new Date(Date.now() + ACTIVATION_TTL_MS), codeAttempts: 0 },
          $unset: { codeLockedUntil: 1 },
        },
      );
      this.sendCodeMail(user.email, user.name, code, 'activate');
    }
    return { message: 'Nếu tài khoản tồn tại và chưa kích hoạt, mã mới đã được gửi tới email' };
  }

  /** Quên mật khẩu: gửi mã 6 số (lưu dạng hash). Luôn trả cùng một câu để không lộ email. */
  async forgotPassword(email: string) {
    const user = await this.userModel.findOne({ email }).select('_id name email').lean();
    if (user) {
      const code = this.genCode();
      await this.userModel.updateOne(
        { _id: user._id },
        {
          $set: {
            resetCode: await hash(code, 8),
            resetCodeExpiredAt: new Date(Date.now() + RESET_TTL_MS),
            codeAttempts: 0,
          },
          $unset: { codeLockedUntil: 1 },
        },
      );
      this.sendCodeMail(user.email, user.name, code, 'reset');
    }
    return { message: 'Nếu email tồn tại, mã đặt lại mật khẩu đã được gửi' };
  }

  async resetPassword(email: string, code: string, password: string) {
    const invalid = () => new BadRequestException('Mã xác nhận không đúng hoặc đã hết hạn');
    const user = await this.userModel
      .findOne({ email })
      .select('+resetCode +resetCodeExpiredAt +codeAttempts +codeLockedUntil')
      .lean();
    if (!user || !user.resetCode || !user.resetCodeExpiredAt) throw invalid();
    this.assertNotLocked(user);
    if (new Date(user.resetCodeExpiredAt).getTime() < Date.now()) throw invalid();
    if (!(await compare(code, user.resetCode))) {
      await this.recordWrongCode(user);
      throw invalid();
    }
    await this.userModel.updateOne(
      { _id: user._id },
      {
        // nhận được mã qua email => coi như email đã xác minh
        $set: { password: await this.getHashPassword(password), codeAttempts: 0, isActive: true },
        // đăng xuất mọi thiết bị
        $unset: {
          resetCode: 1,
          resetCodeExpiredAt: 1,
          codeLockedUntil: 1,
          codeId: 1,
          codeExpiredAt: 1,
          refreshSessions: 1,
          refreshToken: 1,
        },
      },
    );
    return { message: 'Đặt lại mật khẩu thành công' };
  }

  // =====================================================================
  //  Phiên đăng nhập (refresh token)
  // =====================================================================
  /** Thêm phiên mới; dọn phiên hết hạn; chỉ giữ MAX_SESSIONS phiên dùng gần nhất. */
  async createSession(userId: string, session: RefreshSession) {
    await this.userModel.updateOne(
      { _id: userId },
      { $pull: { refreshSessions: { expiresAt: { $lte: new Date() } } } },
    );
    await this.userModel.updateOne(
      { _id: userId },
      { $push: { refreshSessions: { $each: [session], $sort: { rotatedAt: -1 }, $slice: MAX_SESSIONS } } },
    );
  }

  /** Phiên dạng cũ (lưu nguyên token) được chuyển thành phiên mới, xoá token cũ khỏi DB. */
  async migrateLegacySession(userId: string, session: RefreshSession) {
    await this.userModel.updateOne({ _id: userId }, { $unset: { refreshToken: 1 } });
    await this.createSession(userId, session);
  }

  /** Xoay vòng nguyên tử: chỉ thành công nếu phiên vẫn đang ở bộ đếm `fromN`. */
  async rotateSession(userId: string, sid: string, fromN: number, next: SessionState) {
    const res = await this.userModel.updateOne(
      { _id: userId, refreshSessions: { $elemMatch: { sid, n: fromN } } },
      {
        $set: {
          'refreshSessions.$.n': next.n,
          'refreshSessions.$.rotatedAt': next.rotatedAt,
          'refreshSessions.$.expiresAt': next.expiresAt,
        },
      },
    );
    return res.modifiedCount === 1;
  }

  findForRefresh(userId: string) {
    if (!mongoose.Types.ObjectId.isValid(userId)) return null;
    return this.userModel
      .findById(userId)
      .select('+refreshSessions +refreshToken')
      .populate({ path: 'role', select: { name: 1 } })
      .lean();
  }

  removeSession(userId: string, sid: string) {
    return this.userModel.updateOne({ _id: userId }, { $pull: { refreshSessions: { sid } } });
  }

  removeOtherSessions(userId: string, keepSid: string) {
    return this.userModel.updateOne(
      { _id: userId },
      { $pull: { refreshSessions: { sid: { $ne: keepSid } } }, $unset: { refreshToken: 1 } },
    );
  }

  clearLegacyRefresh(userId: string) {
    return this.userModel.updateOne({ _id: userId }, { $unset: { refreshToken: 1 } });
  }

  // =====================================================================
  //  Chat
  // =====================================================================
  getChatToken(userId: string) {
    const stream = this.getStream();
    if (!stream) throw new BadRequestException('Chat chưa được cấu hình (STREAM_KEY/STREAM_SECRET)');
    return stream.createToken(userId.toString());
  }

  async getChatList(userId: string) {
    const user = await this.userModel
      .findById(userId)
      .select('connected')
      .populate('connected', '_id name avatar email company')
      .lean();
    if (!user) throw new NotFoundException('User not found');
    return user.connected;
  }

  async changePassword(userId: string, dto: ChangePasswordDto, currentSid?: string) {
    const user = await this.userModel.findById(userId).select('+password').lean();
    if (!user) throw new NotFoundException('User not found');
    if (!(await this.isValidPassword(dto.old_password, user.password))) {
      throw new BadRequestException('Mật khẩu cũ không đúng');
    }
    await this.userModel.updateOne(
      { _id: userId },
      { $set: { password: await this.getHashPassword(dto.new_password) } },
    );
    // Đăng xuất các thiết bị khác, giữ thiết bị đang dùng
    if (currentSid) await this.removeOtherSessions(userId, currentSid);
    return { message: 'Đổi mật khẩu thành công' };
  }

  // =====================================================================
  //  Hồ sơ ứng viên
  // =====================================================================
  async getProfile(userId: string) {
    const user = await this.userModel.findById(userId).populate(ROLE_POPULATE).lean();
    if (!user) throw new NotFoundException('User not found');
    return user;
  }

  async updateProfile(userId: string, dto: UpdateProfileDto) {
    const $set: Record<string, any> = {};
    const $unset: Record<string, ''> = {};
    for (const key of SELF_FIELDS) {
      if (dto[key] === undefined) continue;
      // null = người dùng xoá giá trị (ví dụ bỏ trống tuổi, lương mong muốn). Tên không được xoá.
      if (dto[key] === null) {
        if (key !== 'name') $unset[key] = '';
      } else $set[key] = dto[key];
    }
    const update: Record<string, any> = { $set };
    if (Object.keys($unset).length) update.$unset = $unset;
    const user = await this.userModel
      .findByIdAndUpdate(userId, update, { new: true })
      .populate(ROLE_POPULATE)
      .lean();
    if (!user) throw new NotFoundException('User not found');
    return user;
  }

  // =====================================================================
  //  Việc đã lưu
  // =====================================================================
  /** Id các job đã lưu còn tồn tại, mới lưu đứng trước. */
  private async savedJobIds(userId: string): Promise<string[]> {
    const user = await this.userModel.findById(userId).select('+savedJobs').lean();
    if (!user) throw new NotFoundException('User not found');
    const ids = (user.savedJobs || []).map((j) => j.toString()).reverse();
    if (!ids.length) return [];
    const alive = await this.jobModel.find({ _id: { $in: ids } }).select('_id').lean();
    const aliveSet = new Set(alive.map((j) => j._id.toString()));
    return ids.filter((idStr) => aliveSet.has(idStr));
  }

  listSavedJobIds(userId: string) {
    return this.savedJobIds(userId);
  }

  async listSavedJobs(userId: string, qs: any) {
    const q = buildListQuery(qs, { maxPageSize: 50 });
    const ids = await this.savedJobIds(userId);
    const pageIds = ids.slice(q.skip, q.skip + q.pageSize);
    const jobs = pageIds.length
      ? await this.jobModel
          .find({ _id: { $in: pageIds } })
          .select('-description -benefits -requirements -__v')
          .lean()
      : [];
    const byId = new Map(jobs.map((j) => [j._id.toString(), j]));
    const result = pageIds.map((idStr) => byId.get(idStr)).filter(Boolean);
    return { meta: paginateMeta(q, ids.length), result };
  }

  /** Lưu việc (gọi lại nhiều lần vẫn chỉ lưu một). */
  async saveJob(userId: string, jobId: string) {
    this.assertId(jobId, 'Job không tồn tại');
    if (!(await this.jobModel.exists({ _id: jobId }))) throw new NotFoundException('Job không tồn tại');
    const user = await this.userModel.findById(userId).select('+savedJobs').lean();
    if (!user) throw new NotFoundException('User not found');
    const saved = (user.savedJobs || []).map((j) => j.toString());
    if (!saved.includes(jobId)) {
      if (saved.length >= MAX_SAVED_JOBS) {
        throw new BadRequestException(`Chỉ lưu được tối đa ${MAX_SAVED_JOBS} việc`);
      }
      await this.userModel.updateOne({ _id: userId }, { $addToSet: { savedJobs: jobId } });
    }
    return { jobId, saved: true };
  }

  async unsaveJob(userId: string, jobId: string) {
    this.assertId(jobId, 'Job không tồn tại');
    await this.userModel.updateOne(
      { _id: userId },
      { $pull: { savedJobs: new mongoose.Types.ObjectId(jobId) } },
    );
    return { jobId, saved: false };
  }
}
