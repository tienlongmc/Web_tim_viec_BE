import { ExecutionContext, Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

/**
 * Chống spam/DDoS tầng ứng dụng.
 * IP lấy từ req.ip (Express đã cấu hình `trust proxy` theo TRUST_PROXY).
 * Nếu server CHỈ nhận traffic qua Cloudflare, đặt TRUST_CF_CONNECTING_IP=true để dùng header CF-Connecting-IP.
 */
@Injectable()
export class AppThrottlerGuard extends ThrottlerGuard {
  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (process.env.THROTTLE_ENABLED === 'false') return true;
    return super.canActivate(context);
  }

  protected async getTracker(req: Record<string, any>): Promise<string> {
    if (process.env.TRUST_CF_CONNECTING_IP === 'true') {
      const cf = req.headers?.['cf-connecting-ip'];
      if (typeof cf === 'string' && cf.length < 64) return cf;
    }
    return req.ip || req.socket?.remoteAddress || 'unknown';
  }
}
