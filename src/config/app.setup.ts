import { Logger, VersioningType } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import mongoSanitize from 'express-mongo-sanitize';
import helmet from 'helmet';
import { extname, join } from 'path';
import { NextFunction, Request, Response } from 'express';
import { AllExceptionsFilter } from 'src/core/all-exceptions.filter';
import { AppValidationPipe } from 'src/core/app-validation.pipe';
import { TransformInterceptor } from 'src/core/transform.interceptor';
import { parseOrigins } from './env.validation';
import { getUploadRoot } from './paths';
import { appName } from './brand';

function parseTrustProxy(v?: string): boolean | number | string {
  if (v === undefined || v === '') return 'loopback';
  if (v === 'true') return true;
  if (v === 'false') return false;
  if (/^\d+$/.test(v)) return Number(v);
  return v; // ví dụ "loopback, 10.0.0.0/8"
}

const LOCAL_DEV_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/i;

/**
 * Origin được phép gọi API từ trình duyệt:
 *  - danh sách CORS_ORIGINS (khớp chính xác; hỗ trợ dạng https://*.vercel.app)
 *  - khi KHÔNG phải production: thêm mọi http://localhost:<cổng> và http://127.0.0.1:<cổng> để dev/test local
 */
export function buildCorsOriginChecker(list: string[], isProd: boolean) {
  const exact = new Set(list.filter((o) => !o.includes('*')).map((o) => o.toLowerCase()));
  const patterns = list
    .filter((o) => o.includes('*'))
    .map((o) => new RegExp('^' + o.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[a-z0-9-]+') + '$', 'i'));
  return (origin: string | undefined): boolean => {
    // Không có header Origin (curl, server gọi server, health check): CORS không áp dụng
    if (!origin) return true;
    const o = origin.replace(/\/+$/, '').toLowerCase();
    if (exact.has(o) || patterns.some((p) => p.test(o))) return true;
    return !isProd && LOCAL_DEV_ORIGIN.test(o);
  };
}

/** Đuôi file được trình duyệt mở trực tiếp; mọi loại khác buộc tải về. */
const INLINE_IMAGE = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);

function uploadHeaders(res: Response, filePath: string) {
  const ext = extname(filePath).toLowerCase();
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (ext === '.pdf') {
    // Xem CV ngay trên tab mới. Không đặt CSP sandbox vì Chrome sẽ không mở được trình xem PDF.
    res.setHeader('Content-Disposition', 'inline');
    return;
  }
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  if (!INLINE_IMAGE.has(ext)) {
    // doc/docx và mọi file lạ còn sót từ thời chưa kiểm tra upload: luôn tải về, không cho chạy trong trình duyệt
    res.setHeader('Content-Disposition', 'attachment');
  }
}

/** Cấu hình dùng chung cho main.ts, lệnh chạy local và e2e test. */
export function configureApp(app: NestExpressApplication) {
  const isProd = process.env.NODE_ENV === 'production';
  const logger = new Logger('HTTP');

  app.set('trust proxy', parseTrustProxy(process.env.TRUST_PROXY));
  // Express 5 mặc định parse query kiểu "simple"; giữ "extended" (qs) như Express 4 để query lồng
  // (vd. filter[a]=b, mảng a[]=1) vẫn được hiểu giống trước khi nâng NestJS 11.
  app.set('query parser', 'extended');
  app.disable('x-powered-by');
  app.disable('etag');

  app.use(
    helmet({
      contentSecurityPolicy: false, // đặt riêng bên dưới (Swagger UI cần script inline)
      crossOriginResourcePolicy: { policy: 'cross-origin' }, // FE khác domain vẫn hiển thị được ảnh/CV
      crossOriginEmbedderPolicy: false,
    }),
  );

  // CORS đứng TRƯỚC body parser để các lỗi 400/413/429 vẫn có header CORS (trình duyệt đọc được thông báo lỗi).
  // Nếu reverse proxy (nginx) đã tự thêm header CORS thì đặt CORS_ENABLED=false để không bị trùng header.
  if (process.env.CORS_ENABLED !== 'false') {
    const allow = buildCorsOriginChecker(parseOrigins(process.env.CORS_ORIGINS), isProd);
    app.enableCors({
      origin: (origin, cb) => cb(null, allow(origin)),
      credentials: true,
      methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'folder_type', 'Accept', 'x-no-retry', 'X-Requested-With'],
      maxAge: 600,
      optionsSuccessStatus: 204,
    });
  }

  app.use(compression({ threshold: 1024 }));
  app.useBodyParser('json', { limit: process.env.BODY_LIMIT || '1mb' });
  app.useBodyParser('urlencoded', { limit: process.env.BODY_LIMIT || '1mb', extended: true });
  app.use(cookieParser());
  // Express 5: req.query là getter chỉ đọc và parse lại mỗi lần truy cập => express-mongo-sanitize không gán lại được
  // (lỗi 500 "Cannot set property query"). Gắn kết quả parse thành thuộc tính thường một lần cho mỗi request.
  app.use((req: Request, _res: Response, next: NextFunction) => {
    Object.defineProperty(req, 'query', { value: req.query, writable: true, configurable: true, enumerable: true });
    next();
  });
  // Xoá mọi khoá bắt đầu bằng "$" trong body/query/params (chống NoSQL injection). Cho phép dấu chấm (company._id=...)
  app.use(mongoSanitize({ allowDots: true }));

  const slowMs = Number(process.env.SLOW_REQUEST_MS) || 1000;
  app.use((req: Request, res: Response, next: NextFunction) => {
    const start = process.hrtime.bigint();
    if (req.path.startsWith('/api') && !req.path.startsWith('/api/docs')) {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
    }
    res.on('finish', () => {
      const ms = Number(process.hrtime.bigint() - start) / 1e6;
      // chỉ ghi method + path (không ghi query/body/header) để log không chứa token hay mật khẩu
      if (ms > slowMs) logger.warn(`Chậm ${ms.toFixed(0)}ms: ${req.method} ${req.path} -> ${res.statusCode}`);
    });
    next();
  });

  // File tải lên: /images/company/<file>, /images/resume/<file>... Tên file ngẫu nhiên nên cho cache 7 ngày.
  const uploadRoot = getUploadRoot();
  const staticOptions = {
    maxAge: '7d',
    index: false as const,
    dotfiles: 'deny' as const,
    redirect: false,
    setHeaders: uploadHeaders,
  };
  app.useStaticAssets(uploadRoot, { prefix: '/images', ...staticOptions });
  // Tương thích dữ liệu cũ: có thời gian mọi file (kể cả logo công ty) bị lưu nhầm vào thư mục resume
  app.useStaticAssets(join(uploadRoot, 'resume'), { prefix: '/images/company', ...staticOptions });

  app.setGlobalPrefix('api');
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: ['1', '2'] });

  const reflector = app.get(Reflector);
  app.useGlobalPipes(new AppValidationPipe());
  app.useGlobalInterceptors(new TransformInterceptor(reflector));
  app.useGlobalFilters(new AllExceptionsFilter());

  if (!isProd || process.env.SWAGGER_ENABLED === 'true') {
    const config = new DocumentBuilder()
      .setTitle(`${appName()} API`)
      .setDescription(
        'Tài liệu API backend. Thành công: { statusCode, message, data }. Lỗi: { statusCode, message, error }.',
      )
      .setVersion('1.0')
      .addBearerAuth()
      .addCookieAuth('refresh_token')
      .build();
    const document = SwaggerModule.createDocument(app, config);
    SwaggerModule.setup('api/docs', app, document, { swaggerOptions: { persistAuthorization: true } });
  }

  app.enableShutdownHooks();
  return app;
}
