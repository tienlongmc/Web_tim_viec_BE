import ms, { StringValue } from 'ms';

/**
 * Kiểm tra biến môi trường khi khởi động.
 * Thiếu biến bắt buộc hoặc giá trị sai => dừng app ngay với thông báo rõ ràng
 * (không in giá trị bí mật ra log).
 */
const REQUIRED = [
  'MONGODB_URI',
  'JWT_ACCESS_TOKEN',
  'JWT_ACCESS_EXPIRE',
  'JWT_REFRESH_TOKEN_SECRET',
  'JWT_REFRESH_TOKEN_EXPIRE',
] as const;

const REQUIRED_IN_PRODUCTION = ['CORS_ORIGINS', 'FRONTEND_URL'] as const;

const DURATION_KEYS = ['JWT_ACCESS_EXPIRE', 'JWT_REFRESH_TOKEN_EXPIRE'];

export function validateEnv(config: Record<string, any>) {
  // Trim tất cả giá trị (file .env cũ có dạng "KEY =value")
  const env: Record<string, any> = {};
  for (const [k, v] of Object.entries(config)) {
    env[k.trim()] = typeof v === 'string' ? v.trim() : v;
  }

  const isProd = env.NODE_ENV === 'production';
  const errors: string[] = [];

  for (const key of REQUIRED) {
    if (!env[key]) errors.push(`Thiếu biến môi trường bắt buộc: ${key}`);
  }
  if (isProd) {
    for (const key of REQUIRED_IN_PRODUCTION) {
      if (!env[key]) errors.push(`Thiếu biến môi trường (production): ${key}`);
    }
  }

  for (const key of DURATION_KEYS) {
    if (env[key]) {
      const val = ms(env[key] as StringValue);
      if (typeof val !== 'number' || !(val > 0)) {
        errors.push(`${key} phải là khoảng thời gian hợp lệ (ví dụ 15m, 1h, 7d)`);
      }
    }
  }

  if (env.MONGODB_URI && !/^mongodb(\+srv)?:\/\//.test(env.MONGODB_URI)) {
    errors.push('MONGODB_URI phải bắt đầu bằng mongodb:// hoặc mongodb+srv://');
  }

  if (isProd) {
    for (const key of ['JWT_ACCESS_TOKEN', 'JWT_REFRESH_TOKEN_SECRET']) {
      if (env[key] && String(env[key]).length < 32) {
        errors.push(`${key} quá ngắn (cần >= 32 ký tự ngẫu nhiên ở production)`);
      }
    }
    if (
      env.JWT_ACCESS_TOKEN &&
      env.JWT_ACCESS_TOKEN === env.JWT_REFRESH_TOKEN_SECRET
    ) {
      errors.push('JWT_ACCESS_TOKEN và JWT_REFRESH_TOKEN_SECRET phải khác nhau');
    }
  }

  if (env.PORT && !/^\d+$/.test(String(env.PORT))) {
    errors.push('PORT phải là số');
  }

  if (errors.length) {
    throw new Error(
      `Cấu hình môi trường không hợp lệ:\n  - ${errors.join('\n  - ')}\n` +
        'Xem file .env.example để biết danh sách biến cần khai báo.',
    );
  }
  return env;
}

/** Danh sách origin cho CORS, lấy từ CORS_ORIGINS (phân tách bằng dấu phẩy). */
export function parseOrigins(value?: string): string[] {
  return (value || '')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}
