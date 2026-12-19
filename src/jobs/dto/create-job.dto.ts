import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDate,
  IsIn,
  IsMongoId,
  IsNotEmpty,
  IsNotEmptyObject,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { WORK_TYPES } from '../schema/job.schema';

const toDate = ({ value }) => (value === undefined || value === null || value === '' ? value : new Date(value));

export class JobCompanyDto {
  @IsMongoId({ message: 'company._id không hợp lệ' })
  _id: string;

  @IsString()
  @MaxLength(200)
  name: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  logo?: string;
}

export class CreateJobDto {
  @ApiProperty()
  @IsNotEmpty({ message: 'name khong duoc trong' })
  @IsString()
  @MaxLength(200)
  name: string;

  @ApiProperty({ type: [String] })
  @IsNotEmpty({ message: 'skill khong duoc trong' })
  @IsArray({ message: 'định dạng là array' })
  @ArrayMaxSize(30)
  @IsString({ each: true, message: 'phải là string' })
  @MaxLength(50, { each: true })
  skills: string[];

  @ApiProperty({ type: JobCompanyDto })
  @IsNotEmptyObject()
  @IsObject()
  @ValidateNested()
  @Type(() => JobCompanyDto)
  company: JobCompanyDto;

  @ApiProperty()
  @IsNotEmpty({ message: 'salary khong duoc trong' })
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  salary: number;

  @ApiProperty()
  @IsNotEmpty({ message: 'quantity khong duoc trong' })
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  quantity: number;

  @ApiProperty()
  @IsNotEmpty({ message: 'level khong duoc trong' })
  @IsString()
  @MaxLength(50)
  level: string;

  @ApiProperty()
  @IsNotEmpty({ message: 'location khong duoc trong' })
  @IsString()
  @MaxLength(100)
  location: string;

  @ApiProperty()
  @IsNotEmpty({ message: 'description khong duoc trong' })
  @IsString()
  @MaxLength(500000)
  description: string;

  @ApiProperty()
  @IsNotEmpty({ message: 'startDate khong duoc trong' })
  @Transform(toDate)
  @IsDate({ message: 'định dạng là Date' })
  startDate: Date;

  @ApiProperty()
  @IsNotEmpty({ message: 'endDate khong duoc trong' })
  @Transform(toDate)
  @IsDate({ message: 'định dạng là Date' })
  endDate: Date;

  @ApiProperty()
  @IsNotEmpty({ message: 'IsActive khong duoc trong' })
  @IsBoolean({ message: 'để kiểu boolean' })
  isActive: boolean;

  // ----- Trường mới (tuỳ chọn) -----
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(0)
  salaryMin?: number;

  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(0)
  salaryMax?: number;

  @ApiPropertyOptional() @IsOptional() @IsBoolean()
  salaryNegotiable?: boolean;

  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(0) @Max(50)
  experience?: number;

  @ApiPropertyOptional({ enum: WORK_TYPES })
  @IsOptional() @IsIn(WORK_TYPES as unknown as string[], { message: 'workType không hợp lệ' })
  workType?: string;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100)
  category?: string;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200000)
  benefits?: string;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200000)
  requirements?: string;
}

export class SearchJobDto {
  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? [value] : value))
  @IsArray()
  @ArrayMaxSize(30)
  @IsString({ each: true })
  @MaxLength(50, { each: true })
  skills?: string[];

  /** FE gửi mảng mã địa điểm (HANOI, HOCHIMINH...) hoặc 1 chuỗi. */
  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? (value ? [value] : []) : value))
  @IsArray()
  @ArrayMaxSize(70)
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  location?: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
}
