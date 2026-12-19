import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsEmail,
  IsInt,
  IsMongoId,
  IsNotEmpty,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { CompanyRefDto } from './create-user.dto';

export class UserCvDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name: string;

  /** Tên file trả về từ POST /files/upload (folder_type: resume). */
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  url: string;
}

/**
 * Chuỗi rỗng coi như không gửi (FE hay gửi "" cho ô để trống).
 * Đọc giá trị gốc từ `obj` vì @Type(() => Number) đã đổi "" thành 0 trước khi tới đây.
 */
const emptyToUndefined = ({ value, obj, key }) => (obj?.[key] === '' ? undefined : value);

/**
 * Hồ sơ ứng viên — PATCH /users/profile.
 * Trường lạ bị LOẠI BỎ thay vì báo lỗi (FE có thể gửi kèm _id, email...).
 */
export class UpdateProfileDto {
  /** Đánh dấu cho AppValidationPipe: loại bỏ trường lạ thay vì trả 400. */
  static readonly stripUnknown: boolean = true;

  @ApiPropertyOptional()
  @IsOptional() @IsString() @IsNotEmpty({ message: 'Tên không được để trống' }) @MaxLength(100)
  name?: string;

  @ApiPropertyOptional()
  @Transform(emptyToUndefined)
  @IsOptional() @Type(() => Number) @IsInt({ message: 'Tuổi phải là số nguyên' }) @Min(0) @Max(150)
  age?: number;

  @ApiPropertyOptional()
  @IsOptional() @IsString() @MaxLength(20)
  gender?: string;

  @ApiPropertyOptional()
  @IsOptional() @IsString() @MaxLength(300)
  address?: string;

  @ApiPropertyOptional()
  @IsOptional() @IsString() @MaxLength(20)
  phone?: string;

  @ApiPropertyOptional()
  @IsOptional() @IsString() @MaxLength(500)
  avatar?: string;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional() @IsArray() @ArrayMaxSize(50) @IsString({ each: true }) @MaxLength(50, { each: true })
  skills?: string[];

  @ApiPropertyOptional()
  @IsOptional() @IsString() @MaxLength(10000)
  experience?: string;

  @ApiPropertyOptional()
  @IsOptional() @IsString() @MaxLength(5000)
  education?: string;

  @ApiPropertyOptional()
  @Transform(emptyToUndefined)
  @IsOptional() @Type(() => Number) @IsNumber({}, { message: 'Mức lương mong muốn phải là số' }) @Min(0)
  expectedSalary?: number;

  @ApiPropertyOptional({ type: [UserCvDto] })
  @IsOptional() @IsArray() @ArrayMaxSize(10) @ValidateNested({ each: true }) @Type(() => UserCvDto)
  cvs?: UserCvDto[];
}

const isObjectId = (v: any) => typeof v === 'string' && /^[0-9a-fA-F]{24}$/.test(v);

/**
 * PATCH /users/:id — dùng chung cho quản trị sửa user và người dùng tự sửa mình.
 * FE hiện gửi cả object account ({...user, ...values}) nên:
 *  - trường lạ (permissions, _id...) bị loại bỏ, không báo lỗi;
 *  - role dạng object {_id, name} được đổi thành _id; role/company rỗng coi như không gửi.
 * Người dùng thường chỉ sửa được hồ sơ của chính mình (kiểm tra trong UsersService.update).
 */
export class UpdateUserDto extends UpdateProfileDto {
  static readonly stripUnknown: boolean = true;

  @ApiPropertyOptional()
  @Transform(emptyToUndefined)
  @IsOptional() @IsEmail({}, { message: 'Email không hợp lệ' }) @MaxLength(254)
  email?: string;

  @ApiPropertyOptional({ description: 'Id của role (chỉ quản trị đổi được)' })
  @Transform(({ value }) => {
    const v = value && typeof value === 'object' ? value._id : value;
    return v === '' || v === null ? undefined : v;
  })
  @IsOptional() @IsMongoId({ message: 'Role phải là kiểu mongoId' })
  role?: string;

  @ApiPropertyOptional({ type: CompanyRefDto, description: 'null = gỡ công ty (chỉ quản trị đổi được)' })
  @Transform(({ value }) => {
    if (value === null) return null;
    if (!value || typeof value !== 'object') return undefined;
    // company rỗng ({_id: '', name: ''}) từ state mặc định của FE => coi như không gửi
    return isObjectId(value._id) ? value : undefined;
  })
  @IsOptional() @IsObject() @ValidateNested() @Type(() => CompanyRefDto)
  company?: CompanyRefDto | null;

  /** Quản trị đặt lại mật khẩu cho user (bỏ trống = giữ nguyên). */
  @ApiPropertyOptional()
  @Transform(emptyToUndefined)
  @IsOptional() @IsString() @MinLength(6, { message: 'Password tối thiểu 6 ký tự' }) @MaxLength(72)
  password?: string;

  @ApiPropertyOptional({ type: [String], description: 'HR thêm ứng viên vào danh sách chat của mình' })
  @Transform(({ value }) =>
    Array.isArray(value) ? value.map((v) => (v && typeof v === 'object' ? String(v._id ?? '') : v)) : value,
  )
  @IsOptional() @IsArray() @ArrayMaxSize(200) @IsMongoId({ each: true })
  connected?: string[];
}

export class ChangePasswordDto {
  @ApiProperty()
  @IsNotEmpty({ message: 'Mật khẩu cũ không được để trống' })
  @IsString()
  @MaxLength(72)
  old_password: string;

  @ApiProperty({ minLength: 6 })
  @IsNotEmpty({ message: 'Mật khẩu mới không được để trống' })
  @IsString()
  @MinLength(6, { message: 'Mật khẩu mới tối thiểu 6 ký tự' })
  @MaxLength(72)
  new_password: string;
}
