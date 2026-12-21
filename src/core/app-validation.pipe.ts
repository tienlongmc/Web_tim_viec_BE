import { ArgumentMetadata, Injectable, ValidationPipe } from '@nestjs/common';

/**
 * ValidationPipe toàn cục: whitelist + forbidNonWhitelisted + transform.
 * Riêng DTO có `static stripUnknown = true` (ví dụ UpdateUserDto mà FE gửi cả object user)
 * thì chỉ loại bỏ trường lạ, không báo lỗi, để giữ tương thích FE hiện tại.
 */
@Injectable()
export class AppValidationPipe extends ValidationPipe {
  private readonly lenient = new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: false,
    transform: true,
  });

  constructor() {
    super({ whitelist: true, forbidNonWhitelisted: true, transform: true });
  }

  transform(value: any, metadata: ArgumentMetadata) {
    if ((metadata.metatype as any)?.stripUnknown === true) {
      return this.lenient.transform(value, metadata);
    }
    return super.transform(value, metadata);
  }
}
