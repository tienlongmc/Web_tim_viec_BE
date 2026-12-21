import { Body, Controller, Get, HttpCode, Post, Req, Res, UseGuards } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiBearerAuth, ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Request, Response } from 'express';
import { AuthService, REFRESH_COOKIE } from './auth.service';
import { Public, ResponseMessage, SkipCheckPermission, User } from 'src/decorator/customize';
import { LocalAuthGuard } from './local-auth.guard';
import { CodeAuthDto, EmailDto, RegisterUserDto, ResetPasswordDto } from 'src/users/dto/create-user.dto';
import { IUser } from 'src/users/user.interface';
import { GoogleAuthGuard } from './google-auth/google-auth.guard';
import { UsersService } from 'src/users/users.service';
import { resolveSafeRedirect } from 'src/core/safe-redirect.util';

/** Giới hạn chặt hơn mặc định cho endpoint nhạy cảm (chống dò mật khẩu, spam đăng ký, spam mail). */
const perMinute = (limit: number) => ({ default: { limit, ttl: 60000 } });

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private authService: AuthService,
    private userService: UsersService,
    private configService: ConfigService,
  ) {}

  private frontendUrl() {
    return (this.configService.get<string>('FRONTEND_URL') || 'http://localhost:3000').replace(/\/+$/, '');
  }

  @Public()
  @UseGuards(LocalAuthGuard)
  @Throttle(perMinute(10))
  @HttpCode(201)
  @Post('/login')
  @ApiOperation({ summary: 'Đăng nhập: trả access_token + user, đặt cookie httpOnly refresh_token' })
  @ApiBody({ schema: { properties: { username: { type: 'string' }, password: { type: 'string' } } } })
  @ResponseMessage('User login')
  handleLogin(@Req() req: Request & { user: any }, @Res({ passthrough: true }) response: Response) {
    return this.authService.login(req.user, response, req.headers['user-agent']);
  }

  @Public()
  @Throttle(perMinute(5))
  @Post('/register')
  @ApiOperation({ summary: 'Đăng ký: gửi mã kích hoạt qua email, trả _id để vào trang kích hoạt' })
  @ResponseMessage('Register a new user')
  handleRegister(@Body() dto: RegisterUserDto) {
    return this.authService.register(dto);
  }

  @Public()
  @Throttle(perMinute(10))
  @Post('/check-code')
  @ApiOperation({ summary: 'Kích hoạt tài khoản bằng mã (sai 5 lần liên tiếp bị khoá 15 phút)' })
  @ResponseMessage('Activate account')
  checkCode(@Body() dto: CodeAuthDto) {
    return this.authService.checkcode(dto);
  }

  @Public()
  @Throttle(perMinute(3))
  @HttpCode(200)
  @Post('/retry-active')
  @ApiOperation({ summary: 'Gửi lại mã kích hoạt' })
  @ResponseMessage('Resend activation code')
  retryActive(@Body() dto: EmailDto) {
    return this.userService.resendActivation(dto.email);
  }

  @Public()
  @Throttle(perMinute(3))
  @HttpCode(200)
  @Post('/forgot-password')
  @ApiOperation({ summary: 'Quên mật khẩu: gửi mã 6 số qua email (luôn trả 200 để không lộ email)' })
  @ResponseMessage('Forgot password')
  forgotPassword(@Body() dto: EmailDto) {
    return this.userService.forgotPassword(dto.email);
  }

  @Public()
  @Throttle(perMinute(5))
  @HttpCode(200)
  @Post('/reset-password')
  @ApiOperation({ summary: 'Đặt mật khẩu mới bằng mã đã gửi qua email (đăng xuất mọi thiết bị)' })
  @ResponseMessage('Reset password')
  resetPassword(@Body() dto: ResetPasswordDto) {
    return this.userService.resetPassword(dto.email, dto.code, dto.password);
  }

  @ApiBearerAuth()
  @SkipCheckPermission()
  @Get('/account')
  @ApiOperation({ summary: 'Thông tin tài khoản đang đăng nhập kèm permissions' })
  @ResponseMessage('Get User information')
  handleGetAccount(@User() user: IUser) {
    return this.authService.getAccount(user);
  }

  @Public()
  @Throttle(perMinute(60))
  @Get('/refresh')
  @ApiOperation({ summary: 'Cấp access token mới từ cookie refresh_token (xoay vòng). Lỗi trả 400' })
  @ResponseMessage('Get User by refresh_token')
  handleRefreshToken(@Req() request: Request, @Res({ passthrough: true }) response: Response) {
    return this.authService.processNewToken(
      request.cookies?.[REFRESH_COOKIE],
      response,
      request.headers['user-agent'],
    );
  }

  /** Tên cũ của /auth/refresh, giữ để tương thích. */
  @Public()
  @Throttle(perMinute(60))
  @Get('token')
  @ApiOperation({ summary: 'Giống /auth/refresh (đường dẫn cũ)', deprecated: true })
  @ResponseMessage('Get User by refresh_token')
  getAccessToken(@Req() request: Request, @Res({ passthrough: true }) response: Response) {
    return this.authService.processNewToken(
      request.cookies?.[REFRESH_COOKIE],
      response,
      request.headers['user-agent'],
    );
  }

  @Public()
  @HttpCode(201)
  @Post('/logout')
  @ApiOperation({ summary: 'Đăng xuất thiết bị hiện tại: huỷ phiên và xoá cookie' })
  @ResponseMessage('logout')
  handleLogout(
    @User() user: IUser,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.authService.logout(response, user, request.cookies?.[REFRESH_COOKIE]);
  }

  // ---------------- Google OAuth ----------------
  @Public()
  @UseGuards(GoogleAuthGuard)
  @Get('google/login')
  @ApiOperation({ summary: 'Bắt đầu đăng nhập Google. ?redirect=/duong-dan-noi-bo (tuỳ chọn)' })
  googleLogin() {
    /* passport chuyển hướng sang Google */
  }

  @Public()
  @UseGuards(GoogleAuthGuard)
  @Get('google')
  @ApiOperation({ summary: 'Giống google/login (đường dẫn cũ)', deprecated: true })
  googleAuth() {
    /* passport chuyển hướng sang Google */
  }

  /**
   * Google gọi về đây. KHÔNG trả token qua URL: chỉ đặt cookie refresh_token (httpOnly) rồi chuyển về FE;
   * FE gọi /auth/refresh để lấy access token. Đích chuyển hướng luôn nằm trong FRONTEND_URL (chống open redirect).
   */
  @Public()
  @UseGuards(GoogleAuthGuard)
  @Get('google/callback')
  @ApiOperation({ summary: 'Google callback: đặt cookie rồi chuyển về FE (không kèm token)' })
  async googleCallback(@Req() req: Request & { user?: any }, @Res() response: Response) {
    const fe = this.frontendUrl();
    const user = req.user;
    if (!user || !user._id) return response.redirect(`${fe}/login?error=google`);
    if (user.isActive === false) {
      return response.redirect(`${fe}/auth/verify/${user._id}`);
    }
    await this.authService.login(user, response, req.headers['user-agent']);

    const successPath = this.configService.get<string>('GOOGLE_SUCCESS_PATH') || '/';
    const target = new URL(resolveSafeRedirect(successPath.startsWith('/') ? successPath : '/', fe));
    const state = typeof req.query?.state === 'string' ? req.query.state : '';
    if (state) {
      const wanted = Buffer.from(state, 'base64url').toString('utf8');
      const safe = resolveSafeRedirect(wanted, fe);
      // chỉ truyền tiếp đường dẫn NỘI BỘ của FE (khác trang chủ); mọi đích khác bị bỏ qua
      if (wanted && safe.startsWith(`${fe}/`) && safe !== `${fe}/`) {
        target.searchParams.set('redirect', safe.slice(fe.length));
      }
    }
    return response.redirect(target.toString());
  }
}
