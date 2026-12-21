import { IsIn, IsNotEmpty, IsString, Matches, MaxLength } from 'class-validator';
import { Transform } from 'class-transformer';

export class CreatePermissionDto {
  @IsNotEmpty({ message: 'name không được để trống' })
  @IsString()
  @MaxLength(200)
  name: string;

  @IsNotEmpty({ message: 'apiPath không được để trống' })
  @IsString()
  @Matches(/^\/[A-Za-z0-9/_:\-]*$/, { message: 'apiPath không hợp lệ' })
  apiPath: string;

  @IsNotEmpty({ message: 'method không được để trống' })
  @Transform(({ value }) => (typeof value === 'string' ? value.toUpperCase() : value))
  @IsIn(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'], { message: 'method không hợp lệ' })
  method: string;

  @IsNotEmpty({ message: 'module không được để trống' })
  @IsString()
  @MaxLength(100)
  module: string;
}
