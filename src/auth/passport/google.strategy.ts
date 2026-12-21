import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ConfigType } from '@nestjs/config';
import { Profile, Strategy } from 'passport-google-oauth20';
import googleOauthConfig from '../google/google-oauth.config';
import { AuthService } from '../auth.service';

@Injectable()
export class GoogleStrategy extends PassportStrategy(Strategy, 'google') {
  constructor(
    private authService: AuthService,
    @Inject(googleOauthConfig.KEY)
    config: ConfigType<typeof googleOauthConfig>,
  ) {
    // Khi chưa cấu hình, dùng giá trị giữ chỗ để app vẫn khởi động; GoogleAuthGuard sẽ trả 503.
    super({
      clientID: config.clientID || 'google-oauth-not-configured',
      clientSecret: config.clientSecret || 'google-oauth-not-configured',
      callbackURL: config.callbackURL || 'http://localhost/api/v1/auth/google/callback',
      scope: ['email', 'profile'],
    });
  }

  async validate(_accessToken: string, _refreshToken: string, profile: Profile) {
    const emailObj = profile.emails?.[0];
    if (!emailObj?.value) throw new UnauthorizedException('Tài khoản Google không có email');
    if ((emailObj as any).verified === false) throw new UnauthorizedException('Email Google chưa xác minh');
    const name = [profile.name?.givenName, profile.name?.familyName].filter(Boolean).join(' ') || profile.displayName;
    return this.authService.validateGoogleUser({
      email: emailObj.value,
      name,
      avatar: profile.photos?.[0]?.value,
    });
  }
}
