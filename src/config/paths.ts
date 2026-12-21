import { join, resolve } from 'path';

/** Thư mục gốc dự án: tính từ vị trí file (src/config hoặc dist/config), không phụ thuộc nơi chạy lệnh. */
export const PROJECT_ROOT = resolve(__dirname, '..', '..');

/** Nơi lưu file tải lên, phục vụ ở /images/<thư mục>/<tên file>. */
export const getUploadRoot = () => resolve(process.env.UPLOAD_ROOT || join(PROJECT_ROOT, 'public', 'images'));
