import { Controller, Get, Post, Body, Patch, Param, Delete, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CompaniesService } from './companies.service';
import { CreateCompanyDto } from './dto/create-company.dto';
import { UpdateCompanyDto } from './dto/update-company.dto';
import { Public, ResponseMessage, User } from 'src/decorator/customize';
import { IUser } from 'src/users/user.interface';

@ApiTags('companies')
@ApiBearerAuth()
@Controller('companies')
export class CompaniesController {
  constructor(private readonly companiesService: CompaniesService) {}

  @Post()
  @ResponseMessage('Create a new company')
  create(@Body() dto: CreateCompanyDto, @User() user: IUser) {
    return this.companiesService.create(dto, user);
  }

  @Get()
  @Public()
  @ResponseMessage('Fetch list of companies with paginate')
  findAll(@Query() qs: Record<string, any>, @User() user?: IUser) {
    return this.companiesService.findAll(qs, user);
  }

  @Get(':id')
  @Public()
  @ResponseMessage('Fetch company by id')
  findOne(@Param('id') id: string, @User() user?: IUser) {
    return this.companiesService.findOne(id, user);
  }

  @Patch(':id')
  @ResponseMessage('Update a company')
  update(@Param('id') id: string, @Body() dto: UpdateCompanyDto, @User() user: IUser) {
    return this.companiesService.update(id, dto, user);
  }

  @Delete(':id')
  @ResponseMessage('Delete a company')
  remove(@Param('id') id: string, @User() user: IUser) {
    return this.companiesService.remove(id, user);
  }
}
