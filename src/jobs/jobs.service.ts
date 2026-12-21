import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import mongoose from 'mongoose';
import { CreateJobDto, SearchJobDto } from './dto/create-job.dto';
import { UpdateJobDto } from './dto/update-job.dto';
import { IUser } from 'src/users/user.interface';
import { SoftDeleteModel } from 'src/core/soft-delete.plugin';
import { Job, JobDocument } from './schema/job.schema';
import { buildListQuery, definedOnly, paginateMeta, safeContainsRegex } from 'src/core/query.util';
import { CacheService, stableKey } from 'src/core/cache.service';
import { slugify } from 'src/core/slug.util';
import { RolesService } from 'src/roles/roles.service';
import { regexKeywordCondition, runWithKeyword } from './job-keyword';
import { hrCompanyScope, isAdmin } from 'src/auth/access.util';

/** Trường nặng (HTML) không trả trong danh sách; lấy ở GET /jobs/:id. */
export const JOB_LIST_PROJECTION = '-description -benefits -requirements -__v';
const NUMERIC_FIELDS = ['salary', 'salaryMin', 'salaryMax', 'quantity', 'experience'];
/** Job đăng "toàn quốc" (mã ALL) khớp với mọi bộ lọc địa điểm. */
const LOCATION_ALL = 'ALL';
/** Thời gian tối đa cho cách tìm gợi ý theo thứ tự ngày trước khi chuyển sang index tên. */
const SUGGEST_FAST_MS = 15;
/** POST /jobs/search: thời gian tối đa cho cách đọc theo thứ tự ngày trước khi chuyển sang text index. */
const SEARCH_FAST_MS = 40;

@Injectable()
export class JobsService {
  constructor(
    @InjectModel(Job.name)
    private jobModel: SoftDeleteModel<JobDocument>,
    private cache: CacheService,
    private rolesService: RolesService,
  ) {}

  private assertId(id: string) {
    if (!mongoose.Types.ObjectId.isValid(id)) throw new NotFoundException('not found job');
  }

  /**
   * Điều kiện cho khách/ứng viên: job đang mở và chưa hết hạn nộp (không có endDate hoặc endDate >= now).
   * Viết `endDate: { $not: { $lt: now } }` thay cho `$or: [{ endDate: null }, { endDate: { $gte: now } }]`:
   * cùng kết quả nhưng MongoDB đếm được chỉ bằng index { isDeleted, isActive, endDate } (không đọc document).
   */
  private publicConditions() {
    return [{ isActive: { $ne: false } }, { endDate: { $not: { $lt: new Date() } } }];
  }

  /** Admin hoặc role có quyền GET /api/v1/jobs (HR) thì thấy cả job đã đóng/hết hạn. */
  private async canManage(user?: IUser) {
    if (!user) return false;
    if (isAdmin(user)) return true;
    const perms = await this.rolesService.getPermissionsCached(user.role?._id);
    return perms.some((p) => p.method === 'GET' && p.apiPath === '/api/v1/jobs');
  }

  /** HR (không phải admin, có gắn công ty) chỉ được thao tác job của công ty mình. */
  private assertCompanyScope(user: IUser, companyId?: any) {
    const scope = hrCompanyScope(user);
    if (scope && scope !== String(companyId ?? '')) {
      throw new ForbiddenException('Bạn chỉ được quản lý job của công ty mình');
    }
  }

  private invalidate() {
    this.cache.invalidate('jobs:');
  }

  async create(dto: CreateJobDto, user: IUser) {
    this.assertCompanyScope(user, dto.company?._id);
    const newJob = await this.jobModel.create({
      ...definedOnly(dto),
      company: { _id: dto.company._id, name: dto.company.name, logo: dto.company.logo ?? '' },
      slug: slugify(dto.name),
      createdBy: { _id: user._id, email: user.email },
    });
    this.invalidate();
    return { _id: newJob._id, createdAt: newJob.createdAt };
  }

  /**
   * Danh sách job. Khách (và khi gửi scope=public): chỉ job đang mở, chưa hết hạn, có cache.
   * Người có quyền quản lý job: thấy tất cả, luôn đọc DB.
   */
  async findAll(qs: any, user?: IUser) {
    const { q: keyword, scope, ...rest } = qs || {};
    const manage = scope !== 'public' && (await this.canManage(user));

    const run = async () => {
      const q = buildListQuery(rest, { defaultSort: { updatedAt: -1 }, numericFields: NUMERIC_FIELDS });
      const and: any[] = [];
      if (Object.keys(q.filter).length) and.push(q.filter);
      if (!manage) and.push(...this.publicConditions());
      const page = async (conds: any[]) => {
        const filter = conds.length === 0 ? {} : conds.length === 1 ? conds[0] : { $and: conds };
        const [total, result] = await Promise.all([
          this.jobModel.countDocuments(filter),
          this.jobModel
            .find(filter)
            .sort(q.sort)
            .skip(q.skip)
            .limit(q.pageSize)
            .select((q.projection as any) ?? JOB_LIST_PROJECTION)
            .lean(),
        ]);
        return { meta: paginateMeta(q, total), result };
      };
      if (typeof keyword === 'string' && keyword.trim()) {
        const empty = { meta: paginateMeta(q, 0), result: [] };
        return runWithKeyword(this.jobModel, keyword, and, page, (r) => r.meta.total === 0, empty);
      }
      return page(and);
    };

    // Chỉ cache cho khách; người đã đăng nhập luôn nhận dữ liệu mới nhất
    if (user) return run();
    return this.cache.wrap(`jobs:list:${stableKey({ ...rest, q: keyword })}`, run);
  }

  async findOne(id: string, user?: IUser) {
    this.assertId(id);
    const load = () => this.jobModel.findById(id).select('-__v').lean();
    const job = user ? await load() : await this.cache.wrap(`jobs:one:${id}`, load);
    if (!job) throw new NotFoundException('not found job');
    return job;
  }

  /** Việc tương tự: cùng kỹ năng/ngành, đang mở; xếp theo số kỹ năng trùng rồi theo độ mới. Tối đa 6. */
  async similar(id: string) {
    this.assertId(id);
    return this.cache.wrap(`jobs:similar:${id}`, async () => {
      const job = await this.jobModel.findById(id).select('skills category location').lean();
      if (!job) throw new NotFoundException('not found job');
      const or: any[] = [];
      if (job.skills?.length) or.push({ skills: { $in: job.skills } });
      if (job.category) or.push({ category: job.category });
      if (!or.length) return [];
      const candidates = await this.jobModel
        .find({ $and: [{ _id: { $ne: job._id } }, { $or: or }, ...this.publicConditions()] })
        .sort({ updatedAt: -1 })
        .limit(40)
        .select(JOB_LIST_PROJECTION)
        .lean();
      const mine = new Set(job.skills || []);
      const score = (j: any) =>
        (j.skills || []).filter((s: string) => mine.has(s)).length +
        (job.category && j.category === job.category ? 1 : 0) +
        (job.location && j.location === job.location ? 0.5 : 0);
      return candidates
        .map((j, i) => ({ j, s: score(j), i }))
        .sort((a, b) => b.s - a.s || a.i - b.i)
        .slice(0, 6)
        .map((x) => x.j);
    });
  }

  /** Gợi ý khi gõ tìm kiếm: tên job chứa từ khoá, không trùng tên, tối đa 10. */
  async suggest(keyword?: string) {
    const kw = String(keyword ?? '')
      .trim()
      .slice(0, 50);
    if (!kw) return [];
    return this.cache.wrap(`jobs:suggest:${kw.toLowerCase()}`, async () => {
      const query = () =>
        this.jobModel
          .find({ $and: [{ name: safeContainsRegex(kw, 50) }, ...this.publicConditions()] })
          .sort({ updatedAt: -1 })
          .limit(50)
          .select('_id name slug');
      // Từ khoá phổ biến: đọc theo thứ tự ngày là nhanh nhất (đủ 50 kết quả sau vài chục job).
      // Từ khoá hiếm: cách đó phải đọc gần hết job => giới hạn thời gian, quá hạn thì so từ khoá trên
      // index { name: 1 } (chỉ đọc job khớp). Thiếu index thì chạy không giới hạn như cũ.
      const rows = await query()
        .maxTimeMS(SUGGEST_FAST_MS)
        .lean()
        .catch(() => query().hint({ name: 1 }).lean())
        .catch(() => query().lean());
      const seen = new Set<string>();
      const out: typeof rows = [];
      for (const r of rows) {
        const key = String(r.name || '')
          .trim()
          .toLowerCase();
        if (!key || seen.has(key)) continue;
        seen.add(key);
        out.push(r);
        if (out.length >= 10) break;
      }
      return out;
    });
  }

  async update(id: string, dto: UpdateJobDto, user: IUser) {
    this.assertId(id);
    const job = await this.jobModel.findById(id).select('company').lean();
    if (!job) throw new NotFoundException('not found job');
    this.assertCompanyScope(user, job.company?._id);
    if (dto.company) this.assertCompanyScope(user, dto.company._id);

    const $set: Record<string, any> = { ...definedOnly(dto), updatedBy: { _id: user._id, email: user.email } };
    if (dto.company) {
      $set.company = { _id: dto.company._id, name: dto.company.name, logo: dto.company.logo ?? '' };
    }
    if (dto.name) $set.slug = slugify(dto.name);
    const updated = await this.jobModel.updateOne({ _id: id }, { $set });
    this.invalidate();
    return updated;
  }

  async remove(id: string, user: IUser) {
    this.assertId(id);
    const job = await this.jobModel.findById(id).select('company').lean();
    if (!job) throw new NotFoundException('not found job');
    this.assertCompanyScope(user, job.company?._id);
    await this.jobModel.updateOne(
      { _id: id },
      { $set: { deletedBy: { _id: user._id, email: user.email }, isActive: false } },
    );
    const res = await this.jobModel.softDelete({ _id: id });
    this.invalidate();
    return res;
  }

  /**
   * POST /jobs/search (ô tìm kiếm trang chủ của FE): kỹ năng (khớp bất kỳ), địa điểm (mảng mã), từ khoá.
   * Luôn là góc nhìn khách. Trả mảng (có thể rỗng), tối đa 50, mới nhất trước.
   */
  async search(body: SearchJobDto) {
    const { skills, location, search } = body || {};
    const and: any[] = [...this.publicConditions()];
    if (skills?.length) and.push({ skills: { $in: skills } });
    const codes = (location || []).filter((l) => l && l !== LOCATION_ALL);
    if (codes.length) and.push({ location: { $in: [...codes, LOCATION_ALL] } });
    const key = `jobs:search:${stableKey({ s: skills, l: codes, q: search?.trim() })}`;
    const find = (conds: any[], maxMs?: number) => {
      const query = this.jobModel.find({ $and: conds }).sort({ updatedAt: -1 }).limit(50).select(JOB_LIST_PROJECTION);
      return (maxMs ? query.maxTimeMS(maxMs) : query).lean();
    };
    return this.cache.wrap(key, async () => {
      if (!search || !search.trim()) return find(and);
      // Từ khoá phổ biến: đọc theo thứ tự ngày là nhanh nhất (đủ 50 job sau ít bước, không cần đếm tổng).
      // Quá thời gian (từ khoá hiếm) thì tìm qua text index.
      const fast = await find([...and, regexKeywordCondition(search.trim())], SEARCH_FAST_MS).catch((e) => {
        if (e?.code === 50) return null; // MaxTimeMSExpired
        throw e;
      });
      if (fast) return fast;
      return runWithKeyword(
        this.jobModel,
        search,
        and,
        (conds) => find(conds),
        (r) => r.length === 0,
        [],
      );
    });
  }

  /** Dùng khi nộp hồ sơ: job phải tồn tại, đang mở và chưa hết hạn. */
  async getApplicableJob(jobId: string) {
    if (!mongoose.Types.ObjectId.isValid(jobId)) throw new BadRequestException('jobId không hợp lệ');
    const job = await this.jobModel.findById(jobId).select('company isActive endDate name').lean();
    if (!job) throw new NotFoundException('Job không tồn tại');
    if (job.isActive === false) throw new BadRequestException('Job đã đóng, không nhận hồ sơ');
    if (job.endDate && new Date(job.endDate).getTime() < Date.now()) {
      throw new BadRequestException('Job đã hết hạn nộp hồ sơ');
    }
    return job;
  }
}
