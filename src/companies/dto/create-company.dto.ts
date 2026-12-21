import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class CreateCompanyDto {
  @ApiProperty()
  @IsNotEmpty({ message: 'Name không được để trống' })
  @IsString()
  @MaxLength(200)
  name: string;

  @ApiProperty()
  @IsNotEmpty({ message: 'Address không được để trống' })
  @IsString()
  @MaxLength(500)
  address: string;

  @ApiProperty()
  @IsNotEmpty({ message: 'Description không được để trống' })
  @IsString()
  @MaxLength(500000)
  description: string;

  @ApiProperty()
  @IsNotEmpty({ message: 'Logo không được để trống' })
  @IsString()
  @MaxLength(500)
  logo: string;
}
