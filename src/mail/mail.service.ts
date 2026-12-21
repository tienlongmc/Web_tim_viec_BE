import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ConfigService } from '@nestjs/config';
import { MailerService } from '@nestjs-modules/mailer';
import { Cron } from '@nestjs/schedule';
import { Model } from 'mongoose';
import { Job, JobDocument } from 'src/jobs/schema/job.schema';
import { Subscriber, SubscriberDocument } from 'src/subscribers/schemas/subscriber.schema';
import { appName, mailFrom } from 'src/config/brand';

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private running = false;

  constructor(
    private mailerService: MailerService,
    private configService: ConfigService,
    @InjectModel(Job.name) private jobModel: Model<JobDocument>,
    @InjectModel(Subscriber.name) private subscriberModel: Model<SubscriberDocument>,
  ) {}

  /** Với pm2 cluster: chỉ instance 0 chạy cron để không gửi trùng mail. */
  private isPrimaryInstance() {
    const id = process.env.NODE_APP_INSTANCE ?? process.env.pm_id;
    return id === undefined || id === '0';
  }

  /** Gửi job mới theo kỹ năng đã đăng ký — 9h sáng thứ Hai hằng tuần. */
  @Cron(process.env.MAIL_CRON || '0 0 9 * * 1', { timeZone: 'Asia/Ho_Chi_Minh' })
  async weeklyCron() {
    if (this.configService.get('MAIL_CRON_ENABLED') !== 'true' || !this.isPrimaryInstance()) return;
    await this.sendJobDigest();
  }

  async sendJobDigest() {
    if (this.running) return { sent: 0, message: 'Đang gửi, vui lòng chờ' };
    this.running = true;
    let sent = 0;
    try {
      const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
      const siteUrl = (this.configService.get<string>('FRONTEND_URL') || 'http://localhost:3000').replace(/\/+$/, '');
      const cursor = this.subscriberModel
        .find({ 'skills.0': { $exists: true } })
        .select('email name skills')
        .lean()
        .cursor();
      for await (const sub of cursor) {
        const jobs = await this.jobModel
          .find({
            skills: { $in: sub.skills },
            isActive: { $ne: false },
            createdAt: { $gte: since },
            $or: [{ endDate: null }, { endDate: { $gte: new Date() } }],
          })
          .sort({ createdAt: -1 })
          .limit(5)
          .select('name slug company.name salary skills')
          .lean();
        if (!jobs.length) continue;
        try {
          await this.mailerService.sendMail({
            to: sub.email,
            from: mailFrom(this.configService.get<string>('MAIL_FROM')),
            subject: `Việc làm mới phù hợp với kỹ năng của bạn | ${appName()}`,
            template: 'new-job',
            // Template dùng chế độ strict: mọi biến phải có giá trị
            context: {
              receiver: sub.name || 'bạn',
              appName: appName(),
              siteUrl,
              jobs: jobs.map((j) => ({
                name: j.name ?? '',
                company: j.company?.name ?? '',
                salary: `${j.salary ?? ''}`.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + ' đ',
                skills: j.skills ?? [],
                url: `${siteUrl}/job/${j.slug || 'viec-lam'}?id=${j._id}`,
              })),
            },
          });
          sent++;
        } catch (e) {
          this.logger.warn(`Gửi mail digest thất bại: ${(e as Error).message}`);
        }
      }
      this.logger.log(`Đã gửi ${sent} email việc làm`);
      return { sent };
    } finally {
      this.running = false;
    }
  }
}
