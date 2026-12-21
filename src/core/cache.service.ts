import { Global, Injectable, Module } from '@nestjs/common';

interface Entry {
  value: any;
  expires: number;
  /** Ước lượng RAM của mục (byte), dùng cho giới hạn CACHE_MAX_MB. */
  size: number;
}

/**
 * Object JS trong RAM tốn khoảng 3-4 lần độ dài JSON của nó
 * (đo thực tế: 1 trang 100 job = 60 KB JSON, giữ ~200 KB heap).
 */
const HEAP_PER_JSON_BYTE = 3.5;

/** Ước lượng RAM một giá trị chiếm (byte). Không đo được (vòng lặp...) thì coi là 0. */
export function approxSize(value: any): number {
  try {
    return Math.ceil((JSON.stringify(value)?.length ?? 0) * HEAP_PER_JSON_BYTE);
  } catch {
    return 0;
  }
}

/**
 * Cache trong bộ nhớ (TTL + giới hạn số mục + giới hạn dung lượng, loại bỏ theo LRU).
 * Giới hạn dung lượng (CACHE_MAX_MB, mặc định 64) giữ RAM ổn định khi bot quét nhiều trang pageSize lớn,
 * tránh pm2 khởi động lại vì vượt PM2_MAX_MEMORY.
 * Dùng cho dữ liệu CÔNG KHAI hay gọi (danh sách việc/công ty trang chủ, chi tiết, gợi ý).
 *
 * Quy ước an toàn dữ liệu:
 *  - Chỉ cache cho KHÁCH (request không có người dùng). Người đã đăng nhập (admin/HR/ứng viên)
 *    luôn đọc thẳng DB, nên sau khi sửa dữ liệu không bao giờ thấy bản cũ dù chạy nhiều tiến trình pm2.
 *  - Mỗi tiến trình có cache riêng, TTL ngắn (mặc định 30 giây); khi dữ liệu đổi thì xoá theo namespace.
 *  - Nhiều request trùng nhau lúc cache hết hạn chỉ chạy 1 truy vấn (dùng chung promise).
 */
@Injectable()
export class CacheService {
  private store = new Map<string, Entry>();
  private pending = new Map<string, Promise<any>>();
  /** Tăng mỗi lần invalidate: kết quả truy vấn bắt đầu TRƯỚC khi dữ liệu đổi sẽ không được lưu. */
  private epoch = 0;
  private readonly maxEntries = Number(process.env.CACHE_MAX_ENTRIES) || 500;
  private readonly maxBytes = (Number(process.env.CACHE_MAX_MB) || 64) * 1024 * 1024;
  private bytes = 0;
  readonly defaultTtlMs = (Number(process.env.CACHE_TTL_SECONDS) || 30) * 1000;
  private readonly enabled = process.env.CACHE_ENABLED !== 'false';
  hits = 0;
  misses = 0;

  get<T = any>(key: string): T | undefined {
    if (!this.enabled) return undefined;
    const e = this.store.get(key);
    if (!e) {
      this.misses++;
      return undefined;
    }
    if (e.expires < Date.now()) {
      this.remove(key);
      this.misses++;
      return undefined;
    }
    // LRU: đưa lên cuối
    this.store.delete(key);
    this.store.set(key, e);
    this.hits++;
    return e.value as T;
  }

  set(key: string, value: any, ttlMs = this.defaultTtlMs) {
    if (!this.enabled) return;
    this.remove(key);
    const size = approxSize(value);
    if (size > this.maxBytes / 4) return; // một mục quá lớn: không cache, không đẩy hết mục khác ra
    while (this.store.size && (this.store.size >= this.maxEntries || this.bytes + size > this.maxBytes)) {
      const oldest = this.store.keys().next().value;
      if (oldest === undefined) break;
      this.remove(oldest);
    }
    this.store.set(key, { value, expires: Date.now() + ttlMs, size });
    this.bytes += size;
  }

  private remove(key: string) {
    const e = this.store.get(key);
    if (!e) return;
    this.bytes -= e.size;
    this.store.delete(key);
  }

  /**
   * Lấy từ cache, không có thì chạy `fn` rồi lưu lại (không lưu null/undefined, không lưu khi lỗi).
   * Key quá dài (query bất thường) thì không cache để tránh tốn RAM.
   */
  async wrap<T>(key: string, fn: () => Promise<T>, ttlMs = this.defaultTtlMs): Promise<T> {
    if (!this.enabled || key.length > 300) return fn();
    const cached = this.get<T>(key);
    if (cached !== undefined) return cached;
    const running = this.pending.get(key);
    if (running) return running as Promise<T>;
    const epoch = this.epoch;
    const p: Promise<T> = Promise.resolve()
      .then(fn)
      .then((value) => {
        if (value !== undefined && value !== null && epoch === this.epoch) this.set(key, value, ttlMs);
        return value;
      });
    this.pending.set(key, p);
    // chỉ gỡ đúng promise của mình (có thể đã bị invalidate và thay bằng promise mới)
    const cleanup = () => {
      if (this.pending.get(key) === p) this.pending.delete(key);
    };
    p.then(cleanup, cleanup);
    return p;
  }

  /** Xoá mọi key bắt đầu bằng namespace, ví dụ "jobs:" */
  invalidate(namespace: string) {
    this.epoch++;
    for (const key of [...this.store.keys()]) {
      if (key.startsWith(namespace)) this.remove(key);
    }
    for (const key of [...this.pending.keys()]) {
      if (key.startsWith(namespace)) this.pending.delete(key);
    }
  }

  clear() {
    this.epoch++;
    this.store.clear();
    this.bytes = 0;
    this.pending.clear();
  }

  stats() {
    return { entries: this.store.size, bytes: this.bytes, hits: this.hits, misses: this.misses };
  }
}

@Global()
@Module({ providers: [CacheService], exports: [CacheService] })
export class CacheModule {}

/** Tạo key ổn định từ object query: thứ tự tham số không ảnh hưởng, giá trị lồng nhau được giữ nguyên. */
export function stableKey(value: any): string {
  const norm = (v: any): any => {
    if (Array.isArray(v)) return v.map(norm);
    if (v && typeof v === 'object') {
      const out: Record<string, any> = {};
      for (const k of Object.keys(v).sort()) out[k] = norm(v[k]);
      return out;
    }
    return v;
  };
  return JSON.stringify(norm(value ?? {}));
}
