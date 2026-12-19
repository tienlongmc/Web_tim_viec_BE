import { Transform, Type } from 'class-transformer';
import {
  IsEmail,
  IsInt,
  IsMongoId,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

const trim = ({ value }) => (typeof value === 'string' ? value.trim() : value);

export class CompanyRefDto {
  @IsNotEmpty()
  @IsMongoId({ message: 'company._id phải là mongoId' })
  _id: string;

  @IsNotEmpty()
  @IsString()
  @MaxLength(200)
  name: string;
}

export class CreateUserDto {
  @ApiProperty()
  @Transform(trim)
  @IsEmail({}, { message: 'Email không đúng định dạng' })
  @IsNotEmpty({ message: 'Email không được để trống' })
  @MaxLength(254)
  email: string;

  @ApiProperty({ minLength: 6 })
  @IsNotEmpty({ message: 'Password không được để trống' })
  @IsString()
  @MinLength(6, { message: 'Password tối thiểu 6 ký tự' })
  @MaxLength(72, { message: 'Password tối đa 72 ký tự' })
  password: string;

  @ApiProperty()
  @Transform(trim)
  @IsNotEmpty({ message: 'Name không được để trống' })
  @IsString()
  @MaxLength(100)
  name: string;

  @ApiProperty()
  @IsNotEmpty({ message: 'Age không được để trống' })
  @Type(() => Number)
  @IsInt({ message: 'Age phải là số nguyên' })
  @Min(0)
  @Max(150)
  age: number;

  @ApiProperty()
  @IsNotEmpty({ message: 'Gender không được để trống' })
  @IsString()
  @MaxLength(20)
  gender: string;

  @ApiProperty()
  @IsNotEmpty({ message: 'Address không được để trống' })
  @IsString()
  @MaxLength(300)
  address: string;

  @ApiProperty()
  @IsMongoId({ message: 'Role phải là kiểu mongoId' })
  role: string;

  @ApiPropertyOptional({ type: CompanyRefDto })
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => CompanyRefDto)
  company?: CompanyRefDto;
}

export class CodeAuthDto {
  @ApiProperty()
  @IsNotEmpty({ message: '_id không được trống' })
  @IsMongoId({ message: '_id không hợp lệ' })
  _id: string;

  @ApiProperty()
  @IsNotEmpty({ message: 'Mã kích hoạt không được trống' })
  @Transform(({ value }) => (value === undefined || value === null ? value : String(value).trim()))
  @Length(4, 10, { message: 'Mã kích hoạt không hợp lệ' })
  code: string;
}

export class RegisterUserDto {
  @ApiProperty()
  @Transform(trim)
  @IsEmail({}, { message: 'Email không đúng định dạng' })
  @IsNotEmpty({ message: 'Email không được để trống' })
  @MaxLength(254)
  email: string;

  @ApiProperty({ minLength: 6 })
  @IsNotEmpty({ message: 'Password không được để trống' })
  @IsString()
  @MinLength(6, { message: 'Password tối thiểu 6 ký tự' })
  @MaxLength(72, { message: 'Password tối đa 72 ký tự' })
  password: string;

  @ApiProperty()
  @Transform(trim)
  @IsNotEmpty({ message: 'Name không được để trống' })
  @IsString()
  @MaxLength(100)
  name: string;

  @ApiProperty()
  @IsNotEmpty({ message: 'Age không được để trống' })
  @Type(() => Number)
  @IsInt({ message: 'Age phải là số nguyên' })
  @Min(0)
  @Max(150)
  age: number;

  @ApiProperty()
  @IsNotEmpty({ message: 'Gender không được để trống' })
  @IsString()
  @MaxLength(20)
  gender: string;

  @ApiProperty()
  @IsNotEmpty({ message: 'Address không được để trống' })
  @IsString()
  @MaxLength(300)
  address: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  avatar?: string;
}

export class EmailDto {
  @ApiProperty()
  @Transform(trim)
  @IsEmail({}, { message: 'Email không đúng định dạng' })
  @MaxLength(254)
  email: string;
}

export class ResetPasswordDto {
  @ApiProperty()
  @Transform(trim)
  @IsEmail({}, { message: 'Email không đúng định dạng' })
  @MaxLength(254)
  email: string;

  @ApiProperty()
  @Transform(({ value }) => (value === undefined || value === null ? value : String(value).trim()))
  @Matches(/^\d{6}$/, { message: 'Mã xác nhận gồm 6 chữ số' })
  code: string;

  @ApiProperty({ minLength: 6 })
  @IsString()
  @MinLength(6, { message: 'Password tối thiểu 6 ký tự' })
  @MaxLength(72, { message: 'Password tối đa 72 ký tự' })
  password: string;
}
