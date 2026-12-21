/**
 * Thương hiệu dùng chung cho email, Swagger... Đổi tên web chỉ cần đặt APP_NAME trong .env.
 * Màu khớp frontend: đỏ hồng #E11D48, bản đậm #BE123C (hover/viền/link), chữ trắng trên nền màu chính.
 */
export const DEFAULT_APP_NAME = 'JobHive';

export const BRAND_COLORS = {
  primary: '#E11D48',
  primaryDark: '#BE123C',
  onPrimary: '#FFFFFF',
} as const;

/** Tên web (APP_NAME, mặc định JobHive). Bỏ dấu nháy, xuống dòng để an toàn khi đặt vào header email. */
export function appName(): string {
  const raw = (process.env.APP_NAME || '').replace(/["\r\n<>]/g, '').trim();
  return raw.slice(0, 60) || DEFAULT_APP_NAME;
}

/** Người gửi mặc định khi chưa đặt MAIL_FROM. */
export function defaultMailFrom(): string {
  return `"${appName()}" <no-reply@example.com>`;
}

/** Người gửi email: MAIL_FROM nếu có, không thì tên thương hiệu. */
export function mailFrom(configured?: string | null): string {
  const v = (configured || '').trim();
  return v || defaultMailFrom();
}
