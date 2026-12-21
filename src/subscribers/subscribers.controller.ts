import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { SubscribersService } from './subscribers.service';
import { CreateSubscriberDto, UpdateSubscriberDto } from './dto/subscriber.dto';
import { ResponseMessage, SkipCheckPermission, User } from 'src/decorator/customize';
import { IUser } from 'src/users/user.interface';

@ApiTags('subscribers')
@ApiBearerAuth()
@Controller('subscribers')
export class SubscribersController {
  constructor(private readonly subscribersService: SubscribersService) {}

  @Post()
  @ResponseMessage('Create a subscriber')
  create(@Body() dto: CreateSubscriberDto, @User() user: IUser) {
    return this.subscribersService.create(dto, user);
  }

  @Post('skills')
  @SkipCheckPermission()
  @ResponseMessage('Get subscriber skills')
  getSkills(@User() user: IUser) {
    return this.subscribersService.getSkills(user);
  }

  @Patch()
  @SkipCheckPermission()
  @ResponseMessage('Update my subscription')
  upsertMine(@Body() dto: UpdateSubscriberDto, @User() user: IUser) {
    return this.subscribersService.upsertMine(dto, user);
  }

  @Get()
  @ResponseMessage('Fetch subscribers with pagination')
  findAll(@Query() qs: Record<string, any>) {
    return this.subscribersService.findAll(qs);
  }

  @Get(':id')
  @ResponseMessage('Fetch subscriber by id')
  findOne(@Param('id') id: string) {
    return this.subscribersService.findOne(id);
  }

  @Delete(':id')
  @ResponseMessage('Delete a subscriber')
  remove(@Param('id') id: string, @User() user: IUser) {
    return this.subscribersService.remove(id, user);
  }
}
