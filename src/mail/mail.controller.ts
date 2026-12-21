import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ResponseMessage } from 'src/decorator/customize';
import { MailService } from './mail.service';

@ApiTags('mail')
@ApiBearerAuth()
@Controller('mail')
export class MailController {
  constructor(private readonly mailService: MailService) {}

  /**
   * Gửi ngay email việc làm theo kỹ năng cho subscribers.
   * Trước đây route này CÔNG KHAI => ai cũng có thể kích hoạt gửi mail hàng loạt.
   * Nay bắt buộc đăng nhập + permission GET /api/v1/mail (admin luôn được).
   */
  @Get()
  @Throttle({ default: { limit: 2, ttl: 60000 } })
  @ResponseMessage('Send job digest email')
  sendNow() {
    return this.mailService.sendJobDigest();
  }
}
