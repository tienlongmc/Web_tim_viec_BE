import { ArrayMaxSize, IsArray, IsEmail, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class CreateSubscriberDto {
  @ApiProperty()
  @IsEmail({}, { message: 'Email không đúng định dạng' })
  @MaxLength(254)
  email: string;

  @ApiProperty()
  @IsNotEmpty({ message: 'name không được để trống' })
  @IsString()
  @MaxLength(100)
  name: string;

  @ApiProperty({ type: [String] })
  @IsArray({ message: 'skills phải là mảng' })
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MaxLength(50, { each: true })
  skills: string[];
}

/** PATCH /subscribers: người dùng cập nhật kỹ năng nhận job qua email (email lấy theo tài khoản). */
export class UpdateSubscriberDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsEmail()
  @MaxLength(254)
  email?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  name?: string;

  @ApiProperty({ type: [String] })
  @IsArray({ message: 'skills phải là mảng' })
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MaxLength(50, { each: true })
  skills: string[];
}
