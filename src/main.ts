import 'dotenv/config';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { configureApp } from './config/app.setup';

async function bootstrap() {
  const logger = new Logger('Bootstrap');
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: false,
    logger: process.env.NODE_ENV === 'production' ? ['error', 'warn', 'log'] : undefined,
  });
  configureApp(app);

  const port = Number(process.env.PORT) || 8000;
  const server = await app.listen(port, process.env.HOST || '0.0.0.0');
  // Giữ kết nối lâu hơn timeout của proxy (nginx/Cloudflare) để tránh lỗi 502 ngẫu nhiên
  server.keepAliveTimeout = Number(process.env.KEEP_ALIVE_TIMEOUT_MS) || 65000;
  server.headersTimeout = server.keepAliveTimeout + 5000;
  logger.log(`Server đang chạy ở cổng ${port} (NODE_ENV=${process.env.NODE_ENV || 'development'})`);

  // pm2 wait_ready: báo đã sẵn sàng nhận request
  if (typeof process.send === 'function') process.send('ready');
}

bootstrap().catch((err) => {
  // Lỗi cấu hình (thiếu biến môi trường...) => in rõ và thoát
  // eslint-disable-next-line no-console
  console.error(err?.message || err);
  process.exit(1);
});
