import { BadRequestException, Injectable, PayloadTooLargeException } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { promises as fs } from 'fs';
import { extname, join, resolve, sep } from 'path';
import { getUploadRoot } from 'src/config/paths';

type Kind = 'document' | 'image';

interface FolderRule {
  kind: Kind;
  maxBytes: number;
}

/** Thư mục được phép (header folder_type). Không có trong danh sách => 400 (chống path traversal). */
export const UPLOAD_FOLDERS: Record<string, FolderRule> = {
  resume: { kind: 'document', maxBytes: 5 * 1024 * 1024 },
  company: { kind: 'image', maxBytes: 2 * 1024 * 1024 },
  user: { kind: 'image', maxBytes: 2 * 1024 * 1024 },
  avatar: { kind: 'image', maxBytes: 2 * 1024 * 1024 },
};

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

const ALLOWED: Record<Kind, Record<string, string[]>> = {
  document: {
    '.pdf': ['application/pdf'],
    '.doc': ['application/msword'],
    '.docx': ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  },
  image: {
    '.jpg': ['image/jpeg'],
    '.jpeg': ['image/jpeg'],
    '.png': ['image/png'],
    '.webp': ['image/webp'],
    '.gif': ['image/gif'],
  },
};

/** Kiểm tra chữ ký nhị phân (magic bytes) — không tin phần mở rộng hay Content-Type do client gửi. */
function detectByMagic(buf: Buffer): string | undefined {
  if (buf.length < 12) return undefined;
  if (buf.subarray(0, 5).toString('latin1') === '%PDF-') return '.pdf';
  if (buf[0] === 0xd0 && buf[1] === 0xcf && buf[2] === 0x11 && buf[3] === 0xe0) return '.doc';
  if (buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04) {
    // DOCX là file ZIP có thư mục word/
    return buf.includes(Buffer.from('word/')) ? '.docx' : '.zip';
  }
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return '.jpg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return '.png';
  if (buf.subarray(0, 4).toString('latin1') === 'GIF8') return '.gif';
  if (buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') {
    return '.webp';
  }
  return undefined;
}

@Injectable()
export class FilesService {
  /** Cùng thư mục với nơi phục vụ file tĩnh /images (xem config/app.setup.ts). */
  readonly root = getUploadRoot();

  async save(file: Express.Multer.File, folderHeader?: string) {
    if (!file || !file.buffer) throw new BadRequestException('Thiếu file (field "fileUpload")');
    const folder = String(folderHeader || '').trim().toLowerCase();
    const rule = UPLOAD_FOLDERS[folder];
    if (!rule) {
      throw new BadRequestException(
        `folder_type không hợp lệ. Cho phép: ${Object.keys(UPLOAD_FOLDERS).join(', ')}`,
      );
    }
    if (file.size > rule.maxBytes) {
      throw new PayloadTooLargeException(`File vượt quá ${Math.round(rule.maxBytes / 1024 / 1024)}MB`);
    }

    const allowed = ALLOWED[rule.kind];
    const ext = extname(file.originalname || '').toLowerCase();
    if (!allowed[ext]) {
      throw new BadRequestException(`Định dạng không được phép. Cho phép: ${Object.keys(allowed).join(', ')}`);
    }
    const magic = detectByMagic(file.buffer);
    const sameFamily = magic === ext || (magic === '.jpg' && ext === '.jpeg');
    if (!magic || !sameFamily) {
      throw new BadRequestException('Nội dung file không khớp với định dạng');
    }

    const fileName = `${Date.now()}-${randomBytes(12).toString('hex')}${ext}`;
    const dir = join(this.root, folder);
    const target = resolve(dir, fileName);
    if (!target.startsWith(resolve(dir) + sep)) throw new BadRequestException('Đường dẫn không hợp lệ');
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(target, file.buffer, { flag: 'wx' });
    return { fileName, path: `/images/${folder}/${fileName}` };
  }
}
