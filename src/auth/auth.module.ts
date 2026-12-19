import { Module } from '@nestjs/common';
import { PassportModule } from '@nestjs/passport';
import { JwtModule } from '@nestjs/jwt';
import { ConfigModule, ConfigService } from '@nestjs/config';
import ms, { StringValue } from 'ms';
import { AuthService } from './auth.service';
import { UsersModule } from 'src/users/users.module';
import { LocalStrategy } from './passport/local.strategy';
import { JwtStrategy } from './passport/jwt.strategy';
import { AuthController } from './auth.contronller';
import { RolesModule } from 'src/roles/roles.module';
import googleOauthConfig from './google/google-oauth.config';
import { GoogleStrategy } from './passport/google.strategy';
import { TokenService } from './token.service';

@Module({
  imports: [
    UsersModule,
    PassportModule,
    RolesModule,
    JwtModule.registerAsync({
      imports: [ConfigModule],
      useFactory: async (configService: ConfigService) => ({
        secret: configService.get<string>('JWT_ACCESS_TOKEN'),
        signOptions: {
          // giây (env đã được kiểm tra hợp lệ lúc khởi động)
          expiresIn: Math.floor((ms(configService.get<string>('JWT_ACCESS_EXPIRE') as StringValue) as number) / 1000),
          algorithm: 'HS256',
        },
      }),
      inject: [ConfigService],
    }),
    ConfigModule.forFeature(googleOauthConfig),
  ],
  providers: [AuthService, TokenService, LocalStrategy, JwtStrategy, GoogleStrategy],
  exports: [AuthService, TokenService],
  controllers: [AuthController],
})
export class AuthModule {}
