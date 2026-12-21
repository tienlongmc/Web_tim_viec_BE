import { Controller, Get, Post, Body, Patch, Param, Delete, Query, HttpCode } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { JobsService } from './jobs.service';
import { CreateJobDto, SearchJobDto } from './dto/create-job.dto';
import { UpdateJobDto } from './dto/update-job.dto';
import { Public, ResponseMessage, User, ViewerAware } from 'src/decorator/customize';
import { IUser } from 'src/users/user.interface';

@ApiTags('jobs')
@ApiBearerAuth()
@Controller('jobs')
export class JobsController {
  constructor(private readonly jobsService: JobsService) {}

  @Post()
  @ApiOperation({ summary: 'Đăng tin (cần quyền POST /api/v1/jobs; HR chỉ đăng cho công ty mình)' })
  @ResponseMessage('Create a new job')
  create(@Body() dto: CreateJobDto, @User() user: IUser) {
    return this.jobsService.create(dto, user);
  }

  @Get()
  @Public()
  @ViewerAware()
  @ApiOperation({
    summary: 'Danh sách job có phân trang và bộ lọc',
    description:
      'Khách chỉ thấy job đang mở, chưa hết hạn. Người có quyền quản lý job (gửi token) thấy tất cả; ' +
      'thêm scope=public để ép góc nhìn khách. Bộ lọc: q, name=/kw/i, skills=A,B, location=HANOI,ALL, ' +
      'salary>=, salary<=, salaryMin, salaryMax, salaryNegotiable, level=A,B, workType, category, experience>=, ' +
      'company._id, sort=-updatedAt|-createdAt|-salary. Không trả description/benefits/requirements.',
  })
  @ApiQuery({ name: 'current', required: false, example: 1 })
  @ApiQuery({ name: 'pageSize', required: false, example: 10, description: 'Tối đa 100' })
  @ApiQuery({ name: 'q', required: false, description: 'Từ khoá: tên job, kỹ năng hoặc tên công ty' })
  @ApiQuery({ name: 'scope', required: false, enum: ['public'] })
  @ResponseMessage('Fetch list of jobs with pagination')
  findAll(@Query() qs: Record<string, any>, @User() user?: IUser) {
    return this.jobsService.findAll(qs, user);
  }

  @Get('suggest')
  @Public()
  @ApiOperation({ summary: 'Gợi ý tên job khi gõ tìm kiếm (tối đa 10)' })
  @ApiQuery({ name: 'q', required: true })
  @ResponseMessage('Suggest jobs')
  suggest(@Query('q') q: string) {
    return this.jobsService.suggest(q);
  }

  @Post('search')
  @Public()
  @HttpCode(201)
  @ApiOperation({ summary: 'Tìm nhanh theo kỹ năng, địa điểm, từ khoá. Trả mảng (tối đa 50)' })
  @ResponseMessage('Searching jobs')
  search(@Body() body: SearchJobDto) {
    return this.jobsService.search(body);
  }

  @Get(':id/similar')
  @Public()
  @ApiOperation({ summary: 'Việc tương tự (tối đa 6)' })
  @ResponseMessage('Similar jobs')
  similar(@Param('id') id: string) {
    return this.jobsService.similar(id);
  }

  @Get(':id')
  @Public()
  @ApiOperation({ summary: 'Chi tiết job (đủ description, benefits, requirements)' })
  @ResponseMessage('Fetch job by id')
  findOne(@Param('id') id: string, @User() user?: IUser) {
    return this.jobsService.findOne(id, user);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Sửa job (cần quyền PATCH /api/v1/jobs/:id)' })
  @ResponseMessage('Update a job')
  update(@Param('id') id: string, @Body() dto: UpdateJobDto, @User() user: IUser) {
    return this.jobsService.update(id, dto, user);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Xoá job (xoá mềm; cần quyền DELETE /api/v1/jobs/:id)' })
  @ResponseMessage('Delete a job')
  remove(@Param('id') id: string, @User() user: IUser) {
    return this.jobsService.remove(id, user);
  }
}
