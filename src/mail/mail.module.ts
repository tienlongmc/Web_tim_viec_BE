import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MailerModule } from '@nestjs-modules/mailer';
import { HandlebarsAdapter } from '@nestjs-modules/mailer/dist/adapters/handlebars.adapter';
import { MongooseModule } from '@nestjs/mongoose';
import { join } from 'path';
import { MailService } from './mail.service';
import { MailController } from './mail.controller';
import { Job, JobSchema } from 'src/jobs/schema/job.schema';
import { Subscriber, SubscriberSchema } from 'src/subscribers/schemas/subscriber.schema';
import { mailFrom } from 'src/config/brand';

@Module({
  imports: [
    MailerModule.forRootAsync({
      useFactory: async (configService: ConfigService) => {
        const host = configService.get<string>('EMAIL_HOST');
        // Không cấu hình SMTP (dev/test) => jsonTransport: không gửi thật, không lỗi
        const transport = host
          ? {
              host,
              port: Number(configService.get('EMAIL_PORT')) || 587,
              secure: configService.get('EMAIL_SECURE') === 'true',
              auth: {
                user: configService.get<string>('MAIL_USERNAME'),
                pass: configService.get<string>('MAIL_PASSWORD'),
              },
              pool: true,
              maxConnections: 3,
            }
          : { jsonTransport: true };
        return {
          transport,
          defaults: { from: mailFrom(configService.get<string>('MAIL_FROM')) },
          template: {
            dir: join(__dirname, 'templates'),
            adapter: new HandlebarsAdapter(),
            options: { strict: true },
          },
        };
      },
      inject: [ConfigService],
    }),
    MongooseModule.forFeature([
      { name: Job.name, schema: JobSchema },
      { name: Subscriber.name, schema: SubscriberSchema },
    ]),
  ],
  controllers: [MailController],
  providers: [MailService],
})
export class MailModule {}
