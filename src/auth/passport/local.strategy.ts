import { Strategy } from 'passport-local';
import { PassportStrategy } from '@nestjs/passport';
import { BadRequestException, Injectable, UnauthorizedException } from '@nestjs/common';
import { AuthService } from '../auth.service';

@Injectable()
export class LocalStrategy extends PassportStrategy(Strategy) {
  constructor(private authService: AuthService) {
    super();
  }

  async validate(username: string, password: string): Promise<any> {
    if (
      typeof username !== 'string' ||
      typeof password !== 'string' ||
      username.length > 254 ||
      password.length > 200
    ) {
      throw new UnauthorizedException('Invalid Username/Password !');
    }
    const user = await this.authService.validateUser(username, password);
    if (!user) {
      throw new UnauthorizedException('Invalid Username/Password !');
    }
    if (user.isActive === false) {
      throw new BadRequestException('Tài khoản chưa được kích hoạt, vui lòng nhập mã kích hoạt đã gửi qua email');
    }
    return user; // req.user
  }
}
