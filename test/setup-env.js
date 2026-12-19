/**
 * Chạy trước MỖI file test (trước khi import AppModule): đặt biến môi trường cho test.
 * Mọi giá trị thật trong .env đều bị ghi đè => test không chạm DB, mail hay dịch vụ thật.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const base = fs.readFileSync(path.join(__dirname, '.e2e-mongo-uri'), 'utf8').trim();
const id = crypto.randomBytes(5).toString('hex');

Object.assign(process.env, {
  NODE_ENV: 'test',
  // mỗi file test một database riêng, xoá sau khi chạy xong
  MONGODB_URI: `${base}/e2e_${id}`,
  JWT_ACCESS_TOKEN: 'e2e-access-secret-0123456789-abcdefghijklmnop',
  JWT_ACCESS_EXPIRE: '15m',
  JWT_REFRESH_TOKEN_SECRET: 'e2e-refresh-secret-9876543210-ponmlkjihgfedcba',
  JWT_REFRESH_TOKEN_EXPIRE: '7d',
  FRONTEND_URL: 'http://localhost:3000',
  CORS_ORIGINS: 'https://webtimviec.test,https://*.preview.test',
  CORS_ENABLED: 'true',
  COOKIE_SAMESITE: '',
  COOKIE_SECURE: '',
  COOKIE_DOMAIN: '',
  TRUST_PROXY: 'loopback',
  TRUST_CF_CONNECTING_IP: 'false',
  THROTTLE_ENABLED: 'false', // bật lại trong file test riêng về giới hạn tốc độ
  THROTTLE_LIMIT: '300',
  THROTTLE_TTL_MS: '60000',
  PERMISSION_CHECK_ENABLED: 'true',
  CACHE_ENABLED: 'true',
  CACHE_TTL_SECONDS: '30',
  SHOULD_INIT: 'false',
  INIT_PASSWORD: '',
  EMAIL_HOST: '',
  MAIL_CRON_ENABLED: 'false',
  GOOGLE_CLIENT_ID: '',
  GOOGLE_SECRET: '',
  GOOGLE_CALLBACK_URL: '',
  GOOGLE_SUCCESS_PATH: '',
  STREAM_KEY: '',
  STREAM_SECRET: '',
  SWAGGER_ENABLED: 'true',
  BODY_LIMIT: '1mb',
  REFRESH_REUSE_GRACE_SECONDS: '',
  REFRESH_MIN_ROTATE_SECONDS: '',
  // thư mục upload tạm trong repo (đã gitignore), xoá sau khi test xong
  UPLOAD_ROOT: path.join(__dirname, '..', '.local', `e2e-uploads-${id}`),
  PORT: '0',
});
