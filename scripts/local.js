/**
 * Chạy backend ở máy local bằng MỘT lệnh:  npm run local
 *
 *  1. Bật MongoDB local (binary portable do mongodb-memory-server quản lý, dữ liệu lưu lại giữa các lần chạy).
 *     Đã có MongoDB riêng thì đặt LOCAL_MONGODB_URI=mongodb://127.0.0.1:27017/ten_db để dùng cái đó.
 *  2. Lần đầu (DB trống) tự tạo dữ liệu mẫu + 3 tài khoản: admin@gmail.com, hr@gmail.com, user@gmail.com (mật khẩu 123456).
 *     Muốn tạo lại từ đầu:  npm run local -- --reset
 *  3. Chạy API ở http://localhost:8000 (Swagger: http://localhost:8000/api/docs).
 *
 * Chỉ dành cho phát triển / test tích hợp với FE. KHÔNG dùng cho production.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const RESET = args.includes('--reset');

/**
 * An toàn: chế độ local KHÔNG đọc cấu hình thật trong file .env.
 * Các biến dưới đây được đặt trước khi app khởi động nên giá trị trong .env (nếu có) bị bỏ qua:
 *  - MONGODB_URI luôn là MongoDB local (đặt ở dưới)  => không bao giờ đụng DB production
 *  - EMAIL_HOST / STREAM_* để trống                   => không gửi mail thật, không ghi vào Stream thật
 * Muốn giữ mail/Stream thật khi chạy local: đặt LOCAL_KEEP_INTEGRATIONS=true.
 */
const forced = { NODE_ENV: 'development', SHOULD_INIT: 'false', MAIL_CRON_ENABLED: 'false' };
if (process.env.LOCAL_KEEP_INTEGRATIONS !== 'true') {
  Object.assign(forced, { EMAIL_HOST: '', STREAM_KEY: '', STREAM_SECRET: '' });
}
Object.assign(process.env, forced);

// Mặc định cho local; đặt biến môi trường cùng tên trước khi chạy lệnh để đổi.
const defaults = {
  PORT: '8000',
  JWT_ACCESS_TOKEN: 'local-dev-access-secret-not-for-production-0001',
  JWT_ACCESS_EXPIRE: '15m',
  JWT_REFRESH_TOKEN_SECRET: 'local-dev-refresh-secret-not-for-production-0002',
  JWT_REFRESH_TOKEN_EXPIRE: '7d',
  FRONTEND_URL: 'http://localhost:3000',
  CORS_ORIGINS: 'http://localhost:3000,http://localhost:4173,http://localhost:5173',
  THROTTLE_LIMIT: '1000',
  GOOGLE_SUCCESS_PATH: '/auth/callback',
};
for (const [k, v] of Object.entries(defaults)) if (!process.env[k]) process.env[k] = v;

const DATA_DIR = process.env.LOCAL_DATA_DIR || (fs.existsSync('D:/tools') ? 'D:/tools/mongo-data-local' : path.join(ROOT, '.local', 'mongo'));
const PID_FILE = path.join(ROOT, '.local', 'local.pid');
const MONGO_PORT = Number(process.env.LOCAL_MONGO_PORT) || 27019;

/** PDF tối thiểu để nút "Xem CV" của hồ sơ mẫu mở được. */
function ensureSampleCv() {
  const dir = path.join(ROOT, 'public', 'images', 'resume');
  const file = path.join(dir, 'seed-cv.pdf');
  if (fs.existsSync(file)) return;
  fs.mkdirSync(dir, { recursive: true });
  const pdf = [
    '%PDF-1.4',
    '1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj',
    '2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj',
    '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 400 200]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj',
    '4 0 obj<</Length 44>>stream',
    'BT /F1 18 Tf 40 100 Td (CV mau - seed) Tj ET',
    'endstream endobj',
    '5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj',
    'trailer<</Root 1 0 R>>',
    '%%EOF',
  ].join('\n');
  fs.writeFileSync(file, pdf);
}

async function startMongo() {
  if (process.env.LOCAL_MONGODB_URI) {
    console.log(`[local] Dùng MongoDB có sẵn: ${process.env.LOCAL_MONGODB_URI.replace(/\/\/[^@/]*@/, '//***@')}`);
    return { uri: process.env.LOCAL_MONGODB_URI, stop: async () => undefined };
  }
  if (!process.env.MONGOMS_DOWNLOAD_DIR && fs.existsSync('D:/tools/mongoms')) {
    process.env.MONGOMS_DOWNLOAD_DIR = 'D:/tools/mongoms';
  }
  if (!process.env.MONGOMS_VERSION) process.env.MONGOMS_VERSION = '7.0.14';
  const { MongoMemoryServer } = require('mongodb-memory-server');
  fs.mkdirSync(DATA_DIR, { recursive: true });
  console.log(`[local] Bật MongoDB local (cổng ${MONGO_PORT}, dữ liệu: ${DATA_DIR})...`);
  const server = await MongoMemoryServer.create({
    instance: {
      port: MONGO_PORT,
      dbPath: DATA_DIR,
      storageEngine: 'wiredTiger',
      args: ['--wiredTigerCacheSizeGB', '0.25'],
    },
  });
  return {
    uri: `mongodb://127.0.0.1:${MONGO_PORT}/web_tim_viec_local`,
    // doCleanup=false: giữ dữ liệu cho lần chạy sau
    stop: () => server.stop({ doCleanup: false, force: false }),
  };
}

async function main() {
  const distMain = path.join(ROOT, 'dist', 'main.js');
  if (!fs.existsSync(distMain)) {
    console.error('Chưa có dist/main.js. Hãy chạy "npm run local" (lệnh này tự build) hoặc "npm run build" trước.');
    process.exit(1);
  }

  const mongo = await startMongo();
  process.env.MONGODB_URI = mongo.uri;

  let stopping = false;
  const shutdown = async (code = 0) => {
    if (stopping) return;
    stopping = true;
    console.log('\n[local] Đang tắt...');
    // chờ Nest đóng HTTP server + kết nối Mongo (enableShutdownHooks) rồi mới tắt mongod
    await new Promise((r) => setTimeout(r, 1500));
    try {
      await mongo.stop();
    } catch {
      /* mongod đã tắt */
    }
    try {
      fs.unlinkSync(PID_FILE);
    } catch {
      /* không có file pid */
    }
    process.exit(code);
  };
  process.on('SIGINT', () => shutdown(0));
  process.on('SIGTERM', () => shutdown(0));
  process.on('SIGBREAK', () => shutdown(0));

  try {
    const { seedDatabase } = require('./lib/seed');
    const summary = await seedDatabase(mongo.uri, { reset: RESET, log: (m) => console.log(`[local] ${m}`) });
    ensureSampleCv();
    if (!summary.skipped) {
      console.log('[local] Tài khoản mẫu (mật khẩu 123456): admin@gmail.com | hr@gmail.com | user@gmail.com');
    }
  } catch (e) {
    console.error(`[local] Seed lỗi: ${e.message}`);
    await shutdown(1);
    return;
  }

  fs.mkdirSync(path.dirname(PID_FILE), { recursive: true });
  fs.writeFileSync(PID_FILE, String(process.pid));
  console.log(`[local] Khởi động API ở http://localhost:${process.env.PORT} ...`);
  require(distMain);
}

main().catch((e) => {
  console.error(`[local] Lỗi: ${e && e.message ? e.message : e}`);
  process.exit(1);
});
