import { Controller, Get, Post, Body, Patch, Param, Delete, Query, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { UsersService } from './users.service';
import { CreateUserDto } from './dto/create-user.dto';
import { ChangePasswordDto, UpdateProfileDto, UpdateUserDto } from './dto/update-user.dto';
import { ResponseMessage, SkipCheckPermission, User } from 'src/decorator/customize';
import { IUser } from './user.interface';

@ApiTags('users')
@ApiBearerAuth()
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  private async createUser(dto: CreateUserDto, user: IUser) {
    const newUser = await this.usersService.create(dto, user);
    return { _id: newUser?._id, createdAt: newUser?.createdAt };
  }

  @Post()
  @ApiOperation({ summary: 'Tạo user (cần quyền POST /api/v1/users)' })
  @ResponseMessage('create a new User')
  create(@Body() dto: CreateUserDto, @User() user: IUser) {
    return this.createUser(dto, user);
  }

  /** Đường dẫn cũ, giữ để tương thích. */
  @Post('post_user')
  @ApiOperation({ summary: 'Tạo user (đường dẫn cũ)', deprecated: true })
  @ResponseMessage('create a new User')
  createLegacy(@Body() dto: CreateUserDto, @User() user: IUser) {
    return this.createUser(dto, user);
  }

  @Get()
  @ApiOperation({ summary: 'Danh sách user có phân trang (cần quyền GET /api/v1/users)' })
  @ResponseMessage('Fetch user with pagination')
  findAll(@Query() qs: Record<string, any>) {
    return this.usersService.findAll(qs);
  }

  // ----- Các route tĩnh phải khai báo TRƯỚC ':id' -----
  @Get('profile')
  @SkipCheckPermission()
  @ApiOperation({ summary: 'Hồ sơ của tôi' })
  @ResponseMessage('Get my profile')
  getProfile(@User() user: IUser) {
    return this.usersService.getProfile(user._id);
  }

  @Patch('profile')
  @SkipCheckPermission()
  @ApiOperation({ summary: 'Cập nhật hồ sơ của tôi (kỹ năng, kinh nghiệm, học vấn, CV...)' })
  @ResponseMessage('Update my profile')
  updateProfile(@User() user: IUser, @Body() dto: UpdateProfileDto) {
    return this.usersService.updateProfile(user._id, dto);
  }

  @Get('saved-jobs/ids')
  @SkipCheckPermission()
  @ApiOperation({ summary: 'Mảng id các việc đã lưu (để tô nút lưu ở danh sách)' })
  @ResponseMessage('Fetch saved job ids')
  listSavedJobIds(@User() user: IUser) {
    return this.usersService.listSavedJobIds(user._id);
  }

  @Get('saved-jobs')
  @SkipCheckPermission()
  @ApiOperation({ summary: 'Việc đã lưu, có phân trang (current, pageSize)' })
  @ResponseMessage('Fetch saved jobs')
  listSavedJobs(@User() user: IUser, @Query() qs: Record<string, any>) {
    return this.usersService.listSavedJobs(user._id, qs);
  }

  @Post('saved-jobs/:jobId')
  @SkipCheckPermission()
  @ApiOperation({ summary: 'Lưu việc (gọi lại vẫn trả thành công)' })
  @ResponseMessage('Save a job')
  saveJob(@User() user: IUser, @Param('jobId') jobId: string) {
    return this.usersService.saveJob(user._id, jobId);
  }

  @Delete('saved-jobs/:jobId')
  @SkipCheckPermission()
  @ApiOperation({ summary: 'Bỏ lưu việc' })
  @ResponseMessage('Unsave a job')
  unsaveJob(@User() user: IUser, @Param('jobId') jobId: string) {
    return this.usersService.unsaveJob(user._id, jobId);
  }

  @Get('chat/token')
  @SkipCheckPermission()
  @ApiOperation({ summary: 'Token Stream chat của tôi' })
  getChatToken(@User() user: IUser) {
    return this.usersService.getChatToken(user._id);
  }

  @Get('listChat/connect')
  @SkipCheckPermission()
  @ApiOperation({ summary: 'Danh sách người đã kết nối chat' })
  getChatList(@User() user: IUser) {
    return this.usersService.getChatList(user._id);
  }

  @Put('change-password')
  @SkipCheckPermission()
  @ApiOperation({ summary: 'Đổi mật khẩu (đăng xuất các thiết bị khác)' })
  @ResponseMessage('Change password')
  changePassword(@User() user: IUser & { sid?: string }, @Body() dto: ChangePasswordDto) {
    return this.usersService.changePassword(user._id, dto, user.sid);
  }

  @Get(':id')
  @SkipCheckPermission()
  @ApiOperation({ summary: 'Xem user: chính mình/quản trị thấy đầy đủ, người khác chỉ thấy tên, avatar, công ty' })
  @ResponseMessage('Fetch user by id')
  findOne(@Param('id') id: string, @User() user: IUser) {
    return this.usersService.findOneForRequester(id, user);
  }

  @Patch(':id')
  @SkipCheckPermission()
  @ApiOperation({
    summary: 'Sửa user: tự sửa hồ sơ mình, hoặc quản trị (quyền PATCH /api/v1/users/:id) sửa người khác',
  })
  @ResponseMessage('Update a User')
  update(@Param('id') id: string, @Body() dto: UpdateUserDto, @User() user: IUser) {
    return this.usersService.update(id, dto, user);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Xoá user (cần quyền DELETE /api/v1/users/:id)' })
  @ResponseMessage('Delete a User')
  remove(@Param('id') id: string, @User() user: IUser) {
    return this.usersService.remove(id, user);
  }
}
