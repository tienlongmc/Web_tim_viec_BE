import { ExtractJwt, Strategy } from 'passport-jwt';
import { PassportStrategy } from '@nestjs/passport';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(configService: ConfigService) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: configService.get<string>('JWT_ACCESS_TOKEN'),
      algorithms: ['HS256'],
    });
  }

  validate(payload: any) {
    const { _id, name, email, role, company, age, address, avatar, sid } = payload || {};
    if (!_id || !email) throw new UnauthorizedException('Token không hợp lệ');
    // req.user (sid = mã phiên đăng nhập của thiết bị này; token cấp bởi bản cũ không có)
    return { _id, name, email, role, company, age, address, avatar, sid };
  }
}
