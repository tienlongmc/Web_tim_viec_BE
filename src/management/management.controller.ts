import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ManagementService } from './management.service';
import { ResponseMessage, SkipCheckPermission, User } from 'src/decorator/customize';
import { IUser } from 'src/users/user.interface';

@ApiTags('management')
@ApiBearerAuth()
@Controller('management')
export class ManagementController {
  constructor(private readonly managementService: ManagementService) {}

  /** Admin: tổng user/công ty/job/CV; HR: job và CV của công ty mình; ứng viên: 403. */
  @Get()
  @SkipCheckPermission()
  @ResponseMessage('Dashboard statistic')
  statistic(@User() user: IUser) {
    return this.managementService.statistic(user);
  }
}
