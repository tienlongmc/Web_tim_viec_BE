/**
 * Chống open redirect: chỉ cho phép
 *  - đường dẫn tương đối nội bộ ("/job/abc"), không phải "//evil.com" hay "/\evil.com"
 *  - URL tuyệt đối có origin nằm trong FRONTEND_URL / CORS_ORIGINS
 * Trả về URL tuyệt đối an toàn (dựa trên FRONTEND_URL) hoặc fallback.
 */
export function resolveSafeRedirect(
  target: string | undefined | null,
  frontendUrl: string,
  allowedOrigins: string[] = [],
): string {
  const base = (frontendUrl || '').replace(/\/+$/, '');
  const fallback = base || '/';
  if (!target || typeof target !== 'string' || target.length > 2048) {
    return fallback;
  }
  const t = target.trim();
  // Ký tự điều khiển / backslash thường dùng để lách kiểm tra
  if (/[\u0000-\u001f\\]/.test(t)) return fallback;

  if (t.startsWith('/') && !t.startsWith('//')) {
    return `${base}${t}`;
  }
  try {
    const url = new URL(t);
    if (!['http:', 'https:'].includes(url.protocol)) return fallback;
    const allowed = new Set(
      [base, ...allowedOrigins].filter(Boolean).map((o) => {
        try {
          return new URL(o).origin;
        } catch {
          return o;
        }
      }),
    );
    return allowed.has(url.origin) ? url.toString() : fallback;
  } catch {
    return fallback;
  }
}
