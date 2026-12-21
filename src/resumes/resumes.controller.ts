import { Controller, Get, Post, Body, Patch, Param, Delete, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ResumesService } from './resumes.service';
import { CreateUserCvDto, UpdateResumeStatusDto } from './dto/create-resume.dto';
import { IUser } from 'src/users/user.interface';
import { ResponseMessage, SkipCheckPermission, User } from 'src/decorator/customize';

@ApiTags('resumes')
@ApiBearerAuth()
@Controller('resumes')
export class ResumesController {
  constructor(private readonly resumesService: ResumesService) {}

  /** Ứng viên nộp CV. Trùng => 409, job đóng/hết hạn => 400. */
  @Post()
  @SkipCheckPermission()
  @ResponseMessage('Create a resume')
  create(@Body() dto: CreateUserCvDto, @User() user: IUser) {
    return this.resumesService.create(dto, user);
  }

  @Post('by-user')
  @SkipCheckPermission()
  @ResponseMessage('Get resume by user')
  getResumeByUser(@User() user: IUser) {
    return this.resumesService.findByUser(user);
  }

  @Get('by-user')
  @SkipCheckPermission()
  @ResponseMessage('Get resume by user (paginated)')
  getResumeByUserPaginated(@User() user: IUser, @Query() qs: Record<string, any>) {
    return this.resumesService.findByUserPaginated(user, qs);
  }

  @Get()
  @ResponseMessage('Fetch list of resumes')
  findAll(@Query() qs: Record<string, any>, @User() user: IUser) {
    return this.resumesService.findAll(qs, user);
  }

  /** Chủ hồ sơ hoặc người có quyền quản lý hồ sơ (HR chỉ xem được hồ sơ công ty mình). */
  @Get(':id')
  @SkipCheckPermission()
  @ResponseMessage('Fetch resume by id')
  findOne(@Param('id') id: string, @User() user: IUser) {
    return this.resumesService.findOne(id, user);
  }

  @Patch(':id')
  @ResponseMessage('Update status resume')
  updateStatus(@Param('id') id: string, @Body() dto: UpdateResumeStatusDto, @User() user: IUser) {
    return this.resumesService.updateStatus(id, dto.status, user);
  }

  @Delete(':id')
  @ResponseMessage('Delete a resume')
  remove(@Param('id') id: string, @User() user: IUser) {
    return this.resumesService.remove(id, user);
  }
}
