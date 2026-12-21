/**
 * Chạy 1 lần trước toàn bộ e2e: chuẩn bị MongoDB TẠM cho test.
 *  - Mặc định: tự bật mongodb-memory-server (không cần cài MongoDB, phù hợp CI).
 *  - Đặt E2E_MONGODB_URI=mongodb://127.0.0.1:<cổng> để dùng một mongod local có sẵn (đỡ tốn RAM).
 * Test KHÔNG BAO GIỜ dùng MONGODB_URI trong .env: URI luôn bị ghi đè ở test/setup-env.js.
 */
const fs = require('fs');
const path = require('path');

const URI_FILE = path.join(__dirname, '.e2e-mongo-uri');

module.exports = async () => {
  let uri = process.env.E2E_MONGODB_URI;
  if (uri) {
    const host = new URL(uri).hostname;
    if (uri.startsWith('mongodb+srv') || !['127.0.0.1', 'localhost'].includes(host)) {
      throw new Error('E2E_MONGODB_URI phải là MongoDB local (127.0.0.1/localhost).');
    }
    uri = uri.replace(/\/+$/, '');
  } else {
    if (!process.env.MONGOMS_DOWNLOAD_DIR && fs.existsSync('D:/tools/mongoms')) {
      process.env.MONGOMS_DOWNLOAD_DIR = 'D:/tools/mongoms';
    }
    if (!process.env.MONGOMS_VERSION) process.env.MONGOMS_VERSION = '7.0.14';
    const { MongoMemoryServer } = require('mongodb-memory-server');
    const server = await MongoMemoryServer.create();
    global.__E2E_MONGO_SERVER__ = server;
    uri = server.getUri().replace(/\/+$/, '');
  }
  fs.writeFileSync(URI_FILE, uri);
};
