import { Controller, Get, Post, Body, Patch, Param, Delete, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { PermissionsService } from './permissions.service';
import { CreatePermissionDto } from './dto/create-permission.dto';
import { UpdatePermissionDto } from './dto/update-permission.dto';
import { ResponseMessage, User } from 'src/decorator/customize';
import { IUser } from 'src/users/user.interface';

@ApiTags('permissions')
@ApiBearerAuth()
@Controller('permissions')
export class PermissionsController {
  constructor(private readonly permissionsService: PermissionsService) {}

  @Post()
  @ResponseMessage('Create a new permission')
  create(@Body() dto: CreatePermissionDto, @User() user: IUser) {
    return this.permissionsService.create(dto, user);
  }

  @Get()
  @ResponseMessage('Fetch permission with pagination')
  findAll(@Query() qs: Record<string, any>) {
    return this.permissionsService.findAll(qs);
  }

  @Get(':id')
  @ResponseMessage('Fetch permission by id')
  findOne(@Param('id') id: string) {
    return this.permissionsService.findOne(id);
  }

  @Patch(':id')
  @ResponseMessage('Update permission')
  update(@Param('id') id: string, @Body() dto: UpdatePermissionDto, @User() user: IUser) {
    return this.permissionsService.update(id, dto, user);
  }

  @Delete(':id')
  @ResponseMessage('Delete permission')
  remove(@Param('id') id: string, @User() user: IUser) {
    return this.permissionsService.remove(id, user);
  }
}
