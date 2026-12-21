import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';
import mongoose from 'mongoose';

/**
 * Bộ lọc lỗi chung.
 *  - Giữ nguyên dạng { statusCode, message, error } mà FE đang đọc (res.message)
 *  - Lỗi mongoose (id sai, validate, trùng khoá) => 400/409 thay vì 500
 *  - Lỗi không lường trước => 500 "Internal server error", KHÔNG trả stack ra ngoài ở production
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Exception');
  private readonly isProd = process.env.NODE_ENV === 'production';

  catch(exception: any, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<Request>();
    if (res.headersSent) return;

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let body: Record<string, any>;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const r = exception.getResponse();
      body =
        typeof r === 'string'
          ? { statusCode: status, message: r, error: exception.name }
          : { statusCode: status, ...(r as object) };
    } else if (exception instanceof mongoose.Error.CastError) {
      status = HttpStatus.BAD_REQUEST;
      body = { statusCode: status, message: `Giá trị không hợp lệ cho trường ${exception.path}`, error: 'Bad Request' };
    } else if (exception instanceof mongoose.Error.ValidationError) {
      status = HttpStatus.BAD_REQUEST;
      body = {
        statusCode: status,
        message: Object.values(exception.errors).map((e) => e.message),
        error: 'Bad Request',
      };
    } else if (exception?.code === 11000) {
      status = HttpStatus.CONFLICT;
      body = { statusCode: status, message: 'Dữ liệu đã tồn tại', error: 'Conflict' };
    } else if (exception?.type === 'entity.too.large') {
      status = HttpStatus.PAYLOAD_TOO_LARGE;
      body = { statusCode: status, message: 'Dữ liệu gửi lên quá lớn', error: 'Payload Too Large' };
    } else if (exception?.type === 'entity.parse.failed') {
      status = HttpStatus.BAD_REQUEST;
      body = { statusCode: status, message: 'JSON không hợp lệ', error: 'Bad Request' };
    } else {
      body = {
        statusCode: status,
        message: 'Internal server error',
        error: 'Internal Server Error',
        ...(this.isProd ? {} : { detail: exception?.message }),
      };
    }

    if (status >= 500) {
      // Chỉ log method + path (bỏ query để không lộ token/mã). Stack chỉ ghi ở log server, không trả ra ngoài.
      const line = `${req.method} ${req.path} -> ${status}: ${exception?.message}`;
      if (exception instanceof HttpException) this.logger.warn(line); // lỗi 5xx chủ động (503 chưa cấu hình...)
      else this.logger.error(line, exception?.stack);
    }

    res.status(status).json(body);
  }
}
