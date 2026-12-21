/**
 * Tắt backend đang chạy bằng "npm run local" (kể cả MongoDB local do nó bật):  npm run local:stop
 * Dùng khi backend được chạy nền (không có cửa sổ để bấm Ctrl+C).
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const PID_FILE = path.join(__dirname, '..', '.local', 'local.pid');

if (!fs.existsSync(PID_FILE)) {
  console.log('Không thấy backend local đang chạy (không có .local/local.pid).');
  process.exit(0);
}
const pid = Number(fs.readFileSync(PID_FILE, 'utf8').trim());
try {
  if (process.platform === 'win32') {
    // /T: tắt cả tiến trình con (mongod)
    execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
  } else {
    process.kill(pid, 'SIGTERM');
  }
  console.log(`Đã tắt backend local (pid ${pid}).`);
} catch {
  console.log(`Tiến trình ${pid} không còn chạy.`);
}
try {
  fs.unlinkSync(PID_FILE);
} catch {
  /* đã xoá */
}
