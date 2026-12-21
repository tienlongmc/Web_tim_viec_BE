import { Model } from 'mongoose';
import { safeContainsRegex } from 'src/core/query.util';

/** Tên text index của jobs (tạo trong job.schema.ts). */
export const JOB_TEXT_INDEX = 'job_text_search';
/** Thời gian tối đa cho mỗi bước dò chuỗi con trên index trước khi lùi về regex như cũ. */
const SUBSTRING_SCAN_MS = 500;
/** Quá nhiều giá trị khớp chuỗi con thì lọc $in không còn lợi, dùng regex như cũ. */
const SUBSTRING_MAX_VALUES = 500;
/** Số job khớp tối đa khi dò chuỗi con trên index. */
const SCAN_ROW_LIMIT = 5000;
const WORD_SPLIT = new RegExp('[^\\p{L}\\p{N}]+', 'u');

/**
 * Từ dùng để tra text index: từ dài nhất trong từ khoá (thường là từ hiếm nhất, nên đọc ít job nhất).
 * Không dùng tìm cụm (phrase) của MongoDB vì nó đọc mọi job chứa BẤT KỲ từ nào trong cụm.
 * Trả '' nếu từ khoá không có chữ/số (vd "++").
 */
export function keywordTextToken(keyword: string) {
  const words = String(keyword).slice(0, 100).split(WORD_SPLIT).filter(Boolean);
  return words.reduce((best, w) => (w.length > best.length ? w : best), '');
}

/** Điều kiện regex như trước đây: tên job, kỹ năng hoặc tên công ty chứa từ khoá (không phân biệt hoa thường). */
export function regexKeywordCondition(keyword: string) {
  const rx = safeContainsRegex(keyword);
  return { $or: [{ name: rx }, { skills: rx }, { 'company.name': rx }] };
}

export function isMissingTextIndex(e: any) {
  return e?.code === 27 || /text index required/i.test(String(e?.message));
}

/**
 * Chạy truy vấn có từ khoá. `base` là các điều kiện lọc khác, `run(and)` thực hiện truy vấn với danh sách
 * điều kiện cuối cùng. Kết quả giữ đúng cách khớp cũ (chuỗi con, không phân biệt hoa thường), nhưng:
 *
 * 1. Dùng text index để chỉ đọc job có chứa nguyên từ dài nhất của từ khoá, rồi lọc lại bằng regex cũ.
 *    Từ khoá hiếm => đọc vài chục job thay vì quét hết.
 * 2. Không có job nào ở bước 1 (vd "dev" chỉ nằm trong "Developer", hoặc không khớp gì) => khớp chuỗi con
 *    đầy đủ như cũ, nhưng dò trên index (tên job, tên công ty, danh sách kỹ năng) rồi lọc bằng $in,
 *    nên từ khoá không khớp gì cũng trả nhanh.
 * 3. Chưa có text index (DB mới, đang tạo index) => regex như cũ.
 *
 * Khác biệt duy nhất so với trước: nếu có job khớp nguyên từ thì job chỉ khớp một phần từ
 * (vd "java" trong "JavaScript") không được trả kèm.
 */
export async function runWithKeyword<T>(
  model: Model<any>,
  keyword: string,
  base: any[],
  run: (and: any[]) => Promise<T>,
  isEmpty: (r: T) => boolean,
  empty: T,
): Promise<T> {
  const kw = String(keyword).trim().slice(0, 100);
  const token = keywordTextToken(kw);
  if (token) {
    try {
      const r = await run([...base, { $text: { $search: token } }, regexKeywordCondition(kw)]);
      if (!isEmpty(r)) return r;
    } catch (e) {
      if (!isMissingTextIndex(e)) throw e;
      return run([...base, regexKeywordCondition(kw)]);
    }
  }
  const sub = await substringCondition(model, kw);
  if (sub === null) return empty;
  return run([...base, sub]);
}

/**
 * Khớp chuỗi con trên tên job / tên công ty (quét key của index, không đọc document) và trên danh sách
 * kỹ năng khác nhau. Trả null nếu không có giá trị nào khớp.
 */
async function substringCondition(model: Model<any>, kw: string): Promise<any | null> {
  const rx = safeContainsRegex(kw);
  const keys = (field: string) =>
    model
      .find({ [field]: rx })
      .hint({ [field]: 1 })
      .select({ _id: 0, [field]: 1 })
      .setOptions({ withDeleted: true })
      .limit(SCAN_ROW_LIMIT)
      .maxTimeMS(SUBSTRING_SCAN_MS)
      .lean()
      .then((rows: any[]) => {
        // quá nhiều job khớp: danh sách có thể thiếu => để regex xử lý
        if (rows.length >= SCAN_ROW_LIMIT) throw new Error('too many');
        return [...new Set(rows.map((r) => (field === 'name' ? r.name : r.company?.name)))];
      });
  try {
    const [names, companies, allSkills] = await Promise.all([
      keys('name'),
      keys('company.name'),
      model.distinct('skills').maxTimeMS(SUBSTRING_SCAN_MS),
    ]);
    const skills = (allSkills as any[]).filter((s) => typeof s === 'string' && rx.test(s));
    const total = names.length + companies.length + skills.length;
    if (total === 0) return null;
    if (total > SUBSTRING_MAX_VALUES) return regexKeywordCondition(kw);
    const or: any[] = [];
    if (names.length) or.push({ name: { $in: names } });
    if (companies.length) or.push({ 'company.name': { $in: companies } });
    if (skills.length) or.push({ skills: { $in: skills } });
    return { $or: or };
  } catch {
    // thiếu index, quá thời gian hoặc quá nhiều job khớp: regex như cũ
    return regexKeywordCondition(kw);
  }
}
