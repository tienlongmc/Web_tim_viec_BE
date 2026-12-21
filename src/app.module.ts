import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { MongooseModule } from '@nestjs/mongoose';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerModule } from '@nestjs/throttler';
import { validateEnv } from './config/env.validation';
import { CacheModule } from './core/cache.service';
import { AppThrottlerGuard } from './core/app-throttler.guard';
import { UsersModule } from './users/users.module';
import { AuthModule } from './auth/auth.module';
import { JwtAuthGuard } from './auth/jwt-auth.guard';
import { CompaniesModule } from './companies/companies.module';
import { JobsModule } from './jobs/jobs.module';
import { FilesModule } from './files/files.module';
import { ResumesModule } from './resumes/resumes.module';
import { PermissionsModule } from './permissions/permissions.module';
import { RolesModule } from './roles/roles.module';
import { DatabasesModule } from './databases/databases.module';
import { MailModule } from './mail/mail.module';
import { ManagementModule } from './management/management.module';
import { SubscribersModule } from './subscribers/subscribers.module';
import { HealthController } from './health/health.controller';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv, cache: true }),
    ScheduleModule.forRoot(),
    ThrottlerModule.forRoot({
      throttlers: [
        {
          name: 'default',
          ttl: Number(process.env.THROTTLE_TTL_MS) || 60000,
          limit: Number(process.env.THROTTLE_LIMIT) || 300,
        },
      ],
      errorMessage: 'Bạn thao tác quá nhanh, vui lòng thử lại sau ít phút',
    }),
    MongooseModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        uri: configService.get<string>('MONGODB_URI'),
        maxPoolSize: Number(configService.get('MONGO_POOL_SIZE')) || 20,
        serverSelectionTimeoutMS: 10000,
        autoIndex: configService.get('MONGO_AUTO_INDEX') !== 'false',
      }),
    }),
    CacheModule,
    RolesModule,
    UsersModule,
    AuthModule,
    CompaniesModule,
    JobsModule,
    FilesModule,
    ResumesModule,
    PermissionsModule,
    DatabasesModule,
    MailModule,
    ManagementModule,
    SubscribersModule,
  ],
  controllers: [HealthController],
  providers: [
    // Thứ tự: giới hạn tốc độ trước, rồi xác thực + phân quyền
    { provide: APP_GUARD, useClass: AppThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
  ],
})
export class AppModule {}
