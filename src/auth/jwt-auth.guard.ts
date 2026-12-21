import {
  ExecutionContext,
  ForbiddenException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import { IS_PUBLIC_KEY, IS_PUBLIC_PERMISSION, IS_VIEWER_AWARE } from 'src/decorator/customize';
import { RolesService } from 'src/roles/roles.service';
import { isAdmin } from './access.util';
import { TokenService } from './token.service';
import { REFRESH_COOKIE } from './auth.service';

const MSG_401 = 'Token không hợp lệ hoặc không có token ở Bearer token trong header request!';

/**
 * Guard toàn cục (đăng ký bằng APP_GUARD trong AppModule):
 *  1. Route @Public(): luôn cho qua. Có Bearer token hợp lệ thì gắn req.user, token sai/hết hạn coi như khách
 *     (riêng route @ViewerAware() xem ghi chú ở decorator).
 *  2. Route còn lại: BẮT BUỘC access token hợp lệ, thiếu => 401.
 *     (Bản cũ cho qua mọi request không có header Authorization nên toàn bộ API quản trị bị mở công khai.)
 *  3. Kiểm tra permission của role theo method + apiPath (ví dụ PATCH /api/v1/jobs/:id), thiếu => 403.
 *     Bỏ qua với admin và route @SkipCheckPermission().
 */
@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  private readonly logger = new Logger(JwtAuthGuard.name);

  constructor(
    private reflector: Reflector,
    private rolesService: RolesService,
    private tokens: TokenService,
  ) {
    super();
  }

  private meta(key: string, context: ExecutionContext) {
    return this.reflector.getAllAndOverride<boolean>(key, [context.getHandler(), context.getClass()]);
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    if (request.method === 'OPTIONS') return true;

    if (this.meta(IS_PUBLIC_KEY, context)) {
      if (request.headers?.authorization) {
        request.__optionalAuth = true;
        try {
          await super.canActivate(context);
        } catch {
          request.user = undefined;
        }
        if (
          !request.user &&
          request.__authFailure === 'TokenExpiredError' &&
          this.meta(IS_VIEWER_AWARE, context) &&
          this.tokens.verifyRefresh(request.cookies?.[REFRESH_COOKIE])
        ) {
          throw new UnauthorizedException(MSG_401);
        }
      }
      return true;
    }

    await super.canActivate(context); // ném 401 nếu thiếu/sai token

    const user = request.user;
    if (
      this.meta(IS_PUBLIC_PERMISSION, context) ||
      isAdmin(user) ||
      process.env.PERMISSION_CHECK_ENABLED === 'false'
    ) {
      return true;
    }

    const method: string = request.method;
    const apiPath: string = request.route?.path;
    const permissions = await this.rolesService.getPermissionsCached(user?.role?._id);
    const ok = permissions.some((p) => p.method?.toUpperCase() === method && p.apiPath === apiPath);
    if (!ok) {
      this.logger.warn(`Từ chối ${method} ${apiPath} cho role ${user?.role?.name ?? '?'}`);
      throw new ForbiddenException('Bạn không có quyền truy cập endpoint này');
    }
    return true;
  }

  handleRequest(err: any, user: any, info: any, context: ExecutionContext) {
    if (err || !user) {
      const request = context.switchToHttp().getRequest();
      if (request?.__optionalAuth) {
        request.__authFailure = info?.name;
        return undefined;
      }
      throw err instanceof UnauthorizedException ? err : new UnauthorizedException(MSG_401);
    }
    return user;
  }
}
