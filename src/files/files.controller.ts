import {
  Controller,
  Headers,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiHeader, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { memoryStorage } from 'multer';
import { FilesService, MAX_UPLOAD_BYTES } from './files.service';
import { ResponseMessage, SkipCheckPermission } from 'src/decorator/customize';

@ApiTags('files')
@ApiBearerAuth()
@Controller('files')
export class FilesController {
  constructor(private readonly filesService: FilesService) {}

  /**
   * Upload 1 file (field "fileUpload", header folder_type: resume|company|user|avatar).
   * resume: pdf/doc/docx <= 5MB; ảnh: jpg/png/webp/gif <= 2MB. Trả { fileName, path }.
   */
  @Post('upload')
  @SkipCheckPermission()
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @ResponseMessage('Upload a file')
  @ApiConsumes('multipart/form-data')
  @ApiHeader({ name: 'folder_type', enum: ['resume', 'company', 'user', 'avatar'] })
  @ApiBody({ schema: { type: 'object', properties: { fileUpload: { type: 'string', format: 'binary' } } } })
  @UseInterceptors(
    FileInterceptor('fileUpload', {
      storage: memoryStorage(),
      limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 10, parts: 20 },
    }),
  )
  uploadFile(@UploadedFile() file: Express.Multer.File, @Headers('folder_type') folderType: string) {
    return this.filesService.save(file, folderType);
  }
}
