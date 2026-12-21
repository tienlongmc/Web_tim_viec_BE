/**
 * Hash / so sánh mật khẩu bằng bcrypt.
 *  - Ưu tiên thư viện native `bcrypt`: chạy trên thread pool của libuv nên KHÔNG chiếm luồng chính của Node
 *    (lúc nhiều người đăng nhập cùng lúc, các API khác không bị chậm theo) và nhanh hơn bản JS.
 *  - Máy không nạp được bản native (thiếu binary dựng sẵn) thì tự dùng `bcryptjs` (JS thuần), kết quả như nhau.
 * Hai thư viện dùng chung định dạng hash ($2a$ / $2b$) nên hash cũ trong DB vẫn đăng nhập được.
 */
import * as bcryptjs from 'bcryptjs';

type BcryptLike = {
  hash(data: string, rounds: number): Promise<string>;
  compare(data: string, encrypted: string): Promise<boolean>;
  hashSync(data: string, rounds: number): string;
};

function load(): { impl: BcryptLike; name: 'bcrypt' | 'bcryptjs' } {
  if (process.env.BCRYPT_IMPL !== 'js') {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const native = require('bcrypt') as BcryptLike;
      return { impl: native, name: 'bcrypt' };
    } catch {
      /* không có binary native => dùng bản JS */
    }
  }
  return { impl: bcryptjs as BcryptLike, name: 'bcryptjs' };
}

const { impl, name } = load();

/** Tên thư viện đang dùng ('bcrypt' native hoặc 'bcryptjs'). */
export const passwordHasher = name;

export const hashPassword = (password: string, rounds: number) => impl.hash(password, rounds);
export const hashPasswordSync = (password: string, rounds: number) => impl.hashSync(password, rounds);
export const comparePassword = (password: string, hashed: string) => impl.compare(password, hashed);
