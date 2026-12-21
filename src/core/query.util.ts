import aqp from 'api-query-params';
import { BadRequestException } from '@nestjs/common';

/**
 * Chuyển query string của FE
 *   ?current=1&pageSize=10&name=/abc/i&level=A,B&salary>=1000&sort=-updatedAt&populate=role&fields=role._id, role.name
 * thành truy vấn MongoDB AN TOÀN (thư viện api-query-params + lớp kiểm soát bên dưới):
 *  - bỏ tham số `filter` (JSON tuỳ ý) và mọi toán tử nguy hiểm ($where, $expr, $function...) => chống NoSQL injection
 *  - regex do người dùng gửi (name=/từ khoá/i) được hiểu là "chứa chuỗi" và escape toàn bộ => chống ReDoS,
 *    ký tự đặc biệt như "C++" không còn làm lỗi 500
 *  - `fields` chỉ nhận giá trị 0/1 (không cho biểu thức), không bao giờ lộ trường bí mật
 *  - chỉ populate các đường dẫn được phép, không populate lồng nhau
 *  - pageSize bị giới hạn (mặc định tối đa 100)
 */

const ALLOWED_OPERATORS = new Set([
  '$eq', '$ne', '$gt', '$gte', '$lt', '$lte', '$in', '$nin', '$exists', '$not',
]);

/** Trường không bao giờ được lọc / sắp xếp / chọn từ query string. */
const ALWAYS_FORBIDDEN = [
  'password',
  'refreshToken',
  'refreshSessions',
  'codeId',
  'codeExpiredAt',
  'codeAttempts',
  'codeLockedUntil',
  'resetCode',
  'resetCodeExpiredAt',
  'isDeleted',
  'deletedAt',
  'deletedBy',
  '__proto__',
  'constructor',
  'prototype',
];

const FIELD_NAME = /^[A-Za-z_][A-Za-z0-9_.]*$/;

export interface ListQueryOptions {
  /** Đường dẫn được phép populate (ví dụ ['role']). Mặc định: không populate. */
  allowedPopulate?: string[];
  /** Trường cấm thêm cho module này. */
  forbiddenFields?: string[];
  /** Trường kiểu số: name=/123/i (FE cũ) => so sánh bằng số thay vì regex không bao giờ khớp. */
  numericFields?: string[];
  defaultSort?: Record<string, 1 | -1>;
  maxPageSize?: number;
  defaultPageSize?: number;
}

export interface ListQuery {
  filter: Record<string, any>;
  sort: Record<string, 1 | -1>;
  population: { path: string; select?: Record<string, 0 | 1> }[];
  projection: Record<string, 0 | 1> | undefined;
  page: number;
  pageSize: number;
  skip: number;
}

export function escapeRegex(input: string) {
  return String(input).replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&');
}

/** Regex "chứa chuỗi" an toàn từ input người dùng. */
export function safeContainsRegex(input: string, maxLen = 100) {
  return new RegExp(escapeRegex(String(input).slice(0, maxLen)), 'i');
}

function isForbiddenField(key: string, forbidden: string[]) {
  if (!FIELD_NAME.test(key)) return true;
  const parts = key.split('.');
  return parts.some((p) => forbidden.includes(p));
}

function sanitizeValue(value: any, depth: number): any {
  if (depth > 4) throw new BadRequestException('Query quá phức tạp');
  if (value instanceof RegExp) {
    // regex còn sót (dạng /a/,/b/ hoặc regex(...)): coi là chuỗi thường
    return new RegExp(escapeRegex(value.source.slice(0, 100)), value.flags.includes('i') ? 'i' : '');
  }
  if (value instanceof Date) return value;
  if (Array.isArray(value)) {
    if (value.length > 100) throw new BadRequestException('Quá nhiều giá trị lọc');
    return value.map((v) => sanitizeValue(v, depth + 1));
  }
  if (value && typeof value === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(value)) {
      if (!ALLOWED_OPERATORS.has(k)) continue; // bên trong 1 trường chỉ cho toán tử so sánh
      out[k] = sanitizeValue(v, depth + 1);
    }
    return out;
  }
  if (typeof value === 'string' && value.length > 500) return value.slice(0, 500);
  return value;
}

/** Chỉ giữ `trường: giá trị/toán tử so sánh`; bỏ mọi khoá bắt đầu bằng $ ở cấp ngoài cùng. */
export function sanitizeFilter(filter: Record<string, any>, forbidden: string[] = []): Record<string, any> {
  const out: Record<string, any> = {};
  const all = [...ALWAYS_FORBIDDEN, ...forbidden];
  let count = 0;
  for (const [key, value] of Object.entries(filter || {})) {
    if (isForbiddenField(key, all)) continue;
    if (++count > 30) throw new BadRequestException('Quá nhiều điều kiện lọc');
    const v = sanitizeValue(value, 0);
    if (v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof RegExp) && !(v instanceof Date)) {
      if (!Object.keys(v).length) continue; // toán tử bị loại hết
    }
    out[key] = v;
  }
  return out;
}

/** Cùng quy ước với api-query-params: /nội dung/ kèm cờ i, g, m. */
const REGEX_LITERAL = /^\/([\s\S]*)\/([igm]*)$/;

export function buildListQuery(qs: any, opts: ListQueryOptions = {}): ListQuery {
  const maxPageSize = opts.maxPageSize ?? 100;
  const defaultPageSize = opts.defaultPageSize ?? 10;
  const forbidden = [...ALWAYS_FORBIDDEN, ...(opts.forbiddenFields ?? [])];
  const numeric = new Set(opts.numericFields ?? []);
  const raw: Record<string, any> = {};
  if (qs && typeof qs === 'object') {
    for (const [k, v] of Object.entries(qs)) raw[k] = v;
  }

  const page = Math.min(Math.max(1, Math.floor(Number(raw.current)) || 1), 100000);
  let pageSize = Math.floor(Number(raw.pageSize)) || defaultPageSize;
  pageSize = Math.min(Math.max(pageSize, 1), maxPageSize);

  for (const k of ['current', 'pageSize', 'filter', 'skip', 'limit']) delete raw[k];

  // name=/từ khoá/i  => điều kiện "chứa từ khoá" (literal). Tách ra trước để thư viện không tự dựng RegExp.
  const containsFilters: Record<string, any> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v !== 'string') continue;
    const m = v.match(REGEX_LITERAL);
    if (!m) continue;
    delete raw[k];
    if (isForbiddenField(k, forbidden)) continue;
    const text = m[1].slice(0, 100);
    if (numeric.has(k)) {
      const n = Number(text);
      if (text.trim() !== '' && Number.isFinite(n)) containsFilters[k] = n;
      continue; // regex rỗng trên trường số = không lọc
    }
    containsFilters[k] = new RegExp(escapeRegex(text), 'i');
  }

  let parsed: any;
  try {
    parsed = aqp(raw, { blacklist: ['current', 'pageSize', 'filter'] });
  } catch {
    throw new BadRequestException('Query không hợp lệ');
  }

  const filter = { ...sanitizeFilter(parsed.filter || {}, forbidden), ...containsFilters };

  const sort: Record<string, 1 | -1> = {};
  for (const [k, v] of Object.entries(parsed.sort || {}).slice(0, 3)) {
    if (!isForbiddenField(k, forbidden)) sort[k] = Number(v) < 0 ? -1 : 1;
  }
  if (!Object.keys(sort).length && opts.defaultSort) Object.assign(sort, opts.defaultSort);

  const cleanSelect = (select: any): Record<string, 0 | 1> | undefined => {
    if (!select || typeof select !== 'object') return undefined;
    const out: Record<string, 0 | 1> = {};
    for (const [k, v] of Object.entries(select)) {
      if ((v === 0 || v === 1) && !isForbiddenField(k, forbidden)) out[k] = v;
    }
    return Object.keys(out).length ? out : undefined;
  };

  const allowedPopulate = new Set(opts.allowedPopulate ?? []);
  const seen = new Set<string>();
  const population: ListQuery['population'] = [];
  for (const p of Array.isArray(parsed.population) ? parsed.population : []) {
    if (!p || typeof p.path !== 'string' || !allowedPopulate.has(p.path) || seen.has(p.path)) continue;
    seen.add(p.path);
    const select = cleanSelect(p.select);
    population.push(select ? { path: p.path, select } : { path: p.path }); // không populate lồng nhau
  }

  const projection = cleanSelect(parsed.projection);

  return { filter, sort, population, projection, page, pageSize, skip: (page - 1) * pageSize };
}

export function paginateMeta(q: ListQuery, total: number) {
  return {
    current: q.page,
    pageSize: q.pageSize,
    pages: Math.ceil(total / q.pageSize),
    total,
  };
}

/** Bỏ các khoá undefined trước khi $set (không ghi đè dữ liệu bằng null). */
export function definedOnly<T extends Record<string, any>>(obj: T): Partial<T> {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj || {})) if (v !== undefined) out[k] = v;
  return out as Partial<T>;
}
