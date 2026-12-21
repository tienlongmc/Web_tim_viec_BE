import { IsArray, IsBoolean, IsMongoId, IsNotEmpty, IsString, MaxLength } from 'class-validator';
import mongoose from 'mongoose';

export class CreateRoleDto {
  @IsNotEmpty({ message: 'name không được để trống' })
  @IsString()
  @MaxLength(100)
  name: string;

  @IsNotEmpty({ message: 'description không được để trống' })
  @IsString()
  @MaxLength(1000)
  description: string;

  @IsNotEmpty({ message: 'isActive không được để trống' })
  @IsBoolean({ message: 'isActive phải là kiểu boolean' })
  isActive: boolean;

  @IsNotEmpty({ message: 'permissions không được để trống' })
  @IsMongoId({ each: true, message: 'permissions phải là kiểu mongoId' })
  @IsArray({ message: 'permissions phải là kiểu array' })
  permissions: mongoose.Schema.Types.ObjectId[];
}
