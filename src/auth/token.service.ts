import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import ms, { StringValue } from 'ms';

export interface RefreshPayload {
  _id: string;
  /** Mã phiên; token dạng cũ (bản trước) không có. */
  sid?: string;
  /** Bộ đếm xoay vòng của phiên tại thời điểm cấp token. */
  n?: number;
  iat: number;
  exp: number;
}

export interface SessionState {
  sid: string;
  n: number;
  rotatedAt: Date;
  expiresAt: Date;
}

/**
 * Ký / kiểm tra refresh token (JWT riêng, secret riêng với access token).
 * Token được dựng hoàn toàn từ trạng thái phiên (sid, n, rotatedAt, expiresAt) nên cùng một trạng thái
 * luôn cho ra cùng một chuỗi token => server cấp lại được "token hiện hành" mà không cần lưu token trong DB.
 */
@Injectable()
export class TokenService {
  private readonly refreshJwt: JwtService;

  constructor(private readonly config: ConfigService) {
    this.refreshJwt = new JwtService({
      secret: this.config.get<string>('JWT_REFRESH_TOKEN_SECRET'),
      signOptions: { algorithm: 'HS256' },
      verifyOptions: { algorithms: ['HS256'] },
    });
  }

  refreshTtlMs(): number {
    return ms(this.config.get<string>('JWT_REFRESH_TOKEN_EXPIRE') as StringValue) as number;
  }

  /** Đọc số giây từ env; không đặt hoặc để trống => dùng mặc định (chuỗi rỗng KHÔNG phải là 0). */
  private seconds(key: string, fallback: number): number {
    const raw = this.config.get(key);
    if (raw === undefined || raw === null || String(raw).trim() === '') return fallback;
    const s = Number(raw);
    return Number.isFinite(s) && s >= 0 ? s : fallback;
  }

  /** Token ngay trước token hiện hành còn dùng được trong khoảng này (2 tab/2 request gọi refresh cùng lúc). */
  reuseGraceMs(): number {
    return this.seconds('REFRESH_REUSE_GRACE_SECONDS', 30) * 1000;
  }

  /** Token vừa cấp chưa quá khoảng này thì không xoay tiếp (gom các lần refresh dồn dập thành một). */
  minRotateIntervalMs(): number {
    return this.seconds('REFRESH_MIN_ROTATE_SECONDS', 10) * 1000;
  }

  signRefresh(userId: string, s: SessionState): string {
    return this.refreshJwt.sign({
      _id: userId,
      sid: s.sid,
      n: s.n,
      iat: Math.floor(new Date(s.rotatedAt).getTime() / 1000),
      exp: Math.floor(new Date(s.expiresAt).getTime() / 1000),
    });
  }

  /** Trả payload nếu chữ ký đúng và chưa hết hạn, ngược lại null. */
  verifyRefresh(token?: string): RefreshPayload | null {
    if (!token || typeof token !== 'string' || token.length > 4096) return null;
    try {
      const payload = this.refreshJwt.verify<RefreshPayload>(token);
      return payload && payload._id ? payload : null;
    } catch {
      return null;
    }
  }
}
