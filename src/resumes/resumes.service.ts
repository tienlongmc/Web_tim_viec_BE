import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import mongoose from 'mongoose';
import { CreateUserCvDto } from './dto/create-resume.dto';
import { IUser } from 'src/users/user.interface';
import { Resume, ResumeDocument } from './schema/resume.schema';
import { SoftDeleteModel } from 'src/core/soft-delete.plugin';
import { buildListQuery, paginateMeta } from 'src/core/query.util';
import { JobsService } from 'src/jobs/jobs.service';
import { hrCompanyScope, isAdmin } from 'src/auth/access.util';
import { RolesService } from 'src/roles/roles.service';

const USER_POPULATE = [
  { path: 'companyId', select: { name: 1, logo: 1 } },
  { path: 'jobId', select: { name: 1, slug: 1 } },
];

@Injectable()
export class ResumesService {
  constructor(
    @InjectModel(Resume.name)
    private resumeModel: SoftDeleteModel<ResumeDocument>,
    private jobsService: JobsService,
    private rolesService: RolesService,
  ) {}

  private assertId(id: string) {
    if (!mongoose.Types.ObjectId.isValid(id)) throw new NotFoundException('not found resume');
  }

  /** Ném 403 nếu HR thao tác hồ sơ không thuộc công ty mình. */
  private assertScope(user: IUser, resume: { companyId?: any }) {
    const scope = hrCompanyScope(user);
    if (scope && resume.companyId?.toString() !== scope) {
      throw new ForbiddenException('Hồ sơ không thuộc công ty của bạn');
    }
  }

  async create(dto: CreateUserCvDto, user: IUser) {
    const job = await this.jobsService.getApplicableJob(dto.jobId);
    const duplicated = await this.resumeModel.exists({ userId: user._id, jobId: dto.jobId });
    if (duplicated) throw new ConflictException('Bạn đã ứng tuyển công việc này rồi');

    const { email, _id } = user;
    const companyId = String(job.company?._id ?? dto.companyId ?? '');
    if (!mongoose.Types.ObjectId.isValid(companyId)) {
      throw new BadRequestException('Job chưa gắn công ty hợp lệ');
    }
    const newCV = await this.resumeModel.create({
      url: dto.url,
      companyId,
      jobId: dto.jobId,
      email,
      userId: _id,
      status: 'PENDING',
      history: [{ status: 'PENDING', updatedAt: new Date(), updatedBy: { _id, email } }],
      createdBy: { _id, email },
    });
    return { _id: newCV._id, createdAt: newCV.createdAt };
  }

  async findAll(qs: any, user: IUser) {
    const q = buildListQuery(qs, {
      defaultSort: { updatedAt: -1 },
      allowedPopulate: ['companyId', 'jobId'],
    });
    const scope = hrCompanyScope(user);
    const filter = scope ? { ...q.filter, companyId: scope } : q.filter;
    const [total, result] = await Promise.all([
      this.resumeModel.countDocuments(filter),
      this.resumeModel
        .find(filter)
        .sort(q.sort)
        .skip(q.skip)
        .limit(q.pageSize)
        .populate(q.population)
        .select(q.projection as any)
        .lean(),
    ]);
    return { meta: paginateMeta(q, total), result };
  }

  async findOne(id: string, user: IUser) {
    this.assertId(id);
    const resume = await this.resumeModel.findById(id).populate(USER_POPULATE).lean();
    if (!resume) throw new NotFoundException('not found resume');
    const isOwner = resume.userId?.toString() === user._id?.toString();
    if (!isOwner) {
      const perms = isAdmin(user) ? null : await this.rolesService.getPermissionsCached(user.role?._id);
      const canManage = isAdmin(user) || perms.some((p) => p.apiPath.startsWith('/api/v1/resumes') && p.method === 'GET');
      if (!canManage) throw new ForbiddenException('Bạn không có quyền xem hồ sơ này');
      this.assertScope(user, { companyId: (resume.companyId as any)?._id ?? resume.companyId });
    }
    return resume;
  }

  async updateStatus(id: string, status: string, user: IUser) {
    this.assertId(id);
    const resume = await this.resumeModel.findById(id).select('companyId').lean();
    if (!resume) throw new NotFoundException('not found resume');
    this.assertScope(user, resume);
    const by = { _id: user._id, email: user.email };
    return this.resumeModel.updateOne(
      { _id: id },
      {
        $set: { status, updatedBy: by },
        $push: { history: { status, updatedAt: new Date(), updatedBy: by } },
      },
    );
  }

  async remove(id: string, user: IUser) {
    this.assertId(id);
    const resume = await this.resumeModel.findById(id).select('companyId').lean();
    if (!resume) throw new NotFoundException('not found resume');
    this.assertScope(user, resume);
    await this.resumeModel.updateOne({ _id: id }, { deletedBy: { _id: user._id, email: user.email } });
    return this.resumeModel.softDelete({ _id: id });
  }

  /** POST /resumes/by-user (FE cũ) — trả mảng, tối đa 100 hồ sơ mới nhất. */
  findByUser(user: IUser) {
    return this.resumeModel
      .find({ userId: user._id })
      .sort({ createdAt: -1 })
      .limit(100)
      .populate(USER_POPULATE)
      .lean();
  }

  /** GET /resumes/by-user — có phân trang. */
  async findByUserPaginated(user: IUser, qs: any) {
    const q = buildListQuery(qs, { maxPageSize: 50 });
    const filter: any = { userId: user._id };
    if (typeof qs?.status === 'string' && qs.status) filter.status = { $in: qs.status.split(',').slice(0, 10) };
    if (typeof qs?.jobId === 'string' && qs.jobId) {
      if (!mongoose.Types.ObjectId.isValid(qs.jobId)) throw new BadRequestException('jobId không hợp lệ');
      filter.jobId = qs.jobId;
    }
    const [total, result] = await Promise.all([
      this.resumeModel.countDocuments(filter),
      this.resumeModel
        .find(filter)
        .sort({ createdAt: -1 })
        .skip(q.skip)
        .limit(q.pageSize)
        .populate(USER_POPULATE)
        .lean(),
    ]);
    return { meta: paginateMeta(q, total), result };
  }
}
