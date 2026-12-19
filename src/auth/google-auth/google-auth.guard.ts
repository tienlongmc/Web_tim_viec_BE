import { ExecutionContext, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { isGoogleConfigured } from '../google/google-oauth.config';

/**
 * - Chưa cấu hình Google OAuth => 503 (không làm sập app như bản cũ).
 * - Bước bắt đầu: nhận ?redirect=/duong-dan và gửi qua tham số `state` của OAuth
 *   (được kiểm tra chống open redirect ở callback).
 * - Bước callback: nếu người dùng từ chối hoặc Google báo lỗi thì vẫn cho vào controller
 *   (req.user rỗng) để chuyển về trang đăng nhập của FE thay vì hiện JSON lỗi.
 */
@Injectable()
export class GoogleAuthGuard extends AuthGuard('google') {
  private isCallback(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest();
    return String(req.path || '').endsWith('/google/callback');
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (!isGoogleConfigured()) {
      throw new ServiceUnavailableException('Đăng nhập Google chưa được cấu hình');
    }
    if (!this.isCallback(context)) {
      return (await super.canActivate(context)) as boolean;
    }
    try {
      await super.canActivate(context);
    } catch {
      context.switchToHttp().getRequest().user = undefined;
    }
    return true;
  }

  getAuthenticateOptions(context: ExecutionContext) {
    if (this.isCallback(context)) return {};
    const req = context.switchToHttp().getRequest();
    const redirect = typeof req.query?.redirect === 'string' ? req.query.redirect.slice(0, 500) : '';
    return redirect ? { state: Buffer.from(redirect, 'utf8').toString('base64url') } : {};
  }
}
