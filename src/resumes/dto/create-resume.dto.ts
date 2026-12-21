import { Transform } from 'class-transformer';
import { IsIn, IsMongoId, IsNotEmpty, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { RESUME_STATUSES } from '../schema/resume.schema';

export class CreateUserCvDto {
  /** Tên file trả về từ POST /files/upload (không được chứa đường dẫn). */
  @ApiProperty()
  @IsNotEmpty({ message: 'url không được trống' })
  @IsString()
  @MaxLength(255)
  @Matches(/^(?!.*\.\.)[^/\\]+$/, { message: 'url không hợp lệ' })
  url: string;

  /** Không bắt buộc: server luôn lấy công ty theo job để tránh gửi sai. */
  @ApiPropertyOptional()
  @Transform(({ value }) => (value === '' || value === null ? undefined : value))
  @IsOptional()
  @IsMongoId({ message: 'companyId phải là mongoId' })
  companyId?: string;

  @ApiProperty()
  @IsNotEmpty({ message: 'jobId không được trống' })
  @IsMongoId({ message: 'jobId phải là mongoId' })
  jobId: string;
}

export class UpdateResumeStatusDto {
  @ApiProperty({ enum: RESUME_STATUSES })
  @IsNotEmpty({ message: 'status không được trống' })
  @IsIn(RESUME_STATUSES as unknown as string[], { message: 'status không hợp lệ' })
  status: string;
}
