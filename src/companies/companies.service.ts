import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import mongoose, { Model } from 'mongoose';
import { CreateCompanyDto } from './dto/create-company.dto';
import { UpdateCompanyDto } from './dto/update-company.dto';
import { Company, CompanyDocument } from './schemas/company.schemas';
import { IUser } from 'src/users/user.interface';
import { SoftDeleteModel } from 'src/core/soft-delete.plugin';
import { buildListQuery, definedOnly, paginateMeta } from 'src/core/query.util';
import { CacheService, stableKey } from 'src/core/cache.service';
import { hrCompanyScope } from 'src/auth/access.util';
import { Job, JobDocument } from 'src/jobs/schema/job.schema';
import { User, UserDocument } from 'src/users/schemas/user.schema';

@Injectable()
export class CompaniesService {
  constructor(
    @InjectModel(Company.name)
    private companyModel: SoftDeleteModel<CompanyDocument>,
    @InjectModel(Job.name) private jobModel: Model<JobDocument>,
    @InjectModel(User.name) private userModel: Model<UserDocument>,
    private cache: CacheService,
  ) {}

  private assertId(id: string) {
    if (!mongoose.Types.ObjectId.isValid(id)) throw new NotFoundException('not found company');
  }

  private assertScope(user: IUser, id: string) {
    const scope = hrCompanyScope(user);
    if (scope && scope !== id) throw new ForbiddenException('Bạn chỉ được quản lý công ty của mình');
  }

  async create(dto: CreateCompanyDto, user: IUser) {
    const created = await this.companyModel.create({
      ...definedOnly(dto),
      createdBy: { _id: user._id, email: user.email },
    });
    this.cache.invalidate('companies:');
    return created;
  }

  /** Danh sách công ty (công khai). Khách dùng cache; người đã đăng nhập luôn đọc DB. */
  async findAll(qs: any, user?: IUser) {
    const run = async () => {
      const q = buildListQuery(qs, { defaultSort: { updatedAt: -1 } });
      const [total, result] = await Promise.all([
        this.companyModel.countDocuments(q.filter),
        this.companyModel
          .find(q.filter)
          .sort(q.sort)
          .skip(q.skip)
          .limit(q.pageSize)
          .select((q.projection as any) ?? '-__v')
          .lean(),
      ]);
      return { meta: paginateMeta(q, total), result };
    };
    return user ? run() : this.cache.wrap(`companies:list:${stableKey(qs)}`, run);
  }

  async findOne(id: string, user?: IUser) {
    this.assertId(id);
    const load = () => this.companyModel.findById(id).select('-__v').lean();
    const company = user ? await load() : await this.cache.wrap(`companies:one:${id}`, load);
    if (!company) throw new NotFoundException('not found company');
    return company;
  }

  async update(id: string, dto: UpdateCompanyDto, user: IUser) {
    this.assertId(id);
    this.assertScope(user, id);
    const res = await this.companyModel.updateOne(
      { _id: id },
      { $set: { ...definedOnly(dto), updatedBy: { _id: user._id, email: user.email } } },
    );
    if (!res.matchedCount) throw new NotFoundException('not found company');
    await this.syncEmbeddedCompany(id, dto);
    this.cache.invalidate('companies:');
    return res;
  }

  /**
   * Job và user lưu kèm bản sao {_id, name, logo} của công ty. Khi đổi tên/logo công ty thì cập nhật
   * các bản sao đó để trang việc làm không hiển thị tên/logo cũ.
   */
  private async syncEmbeddedCompany(id: string, dto: UpdateCompanyDto) {
    const jobSet: Record<string, any> = {};
    if (dto.name !== undefined) jobSet['company.name'] = dto.name;
    if (dto.logo !== undefined) jobSet['company.logo'] = dto.logo;
    if (!Object.keys(jobSet).length) return;
    // _id của công ty trong job/user có thể được lưu dạng chuỗi hoặc ObjectId
    const idMatch = { $in: [id, new mongoose.Types.ObjectId(id)] };
    await this.jobModel.updateMany({ 'company._id': idMatch }, { $set: jobSet }, { timestamps: false });
    if (dto.name !== undefined) {
      await this.userModel.updateMany(
        { 'company._id': idMatch },
        { $set: { 'company.name': dto.name } },
        { timestamps: false },
      );
    }
    this.cache.invalidate('jobs:');
  }

  async remove(id: string, user: IUser) {
    this.assertId(id);
    this.assertScope(user, id);
    const exists = await this.companyModel.exists({ _id: id });
    if (!exists) throw new NotFoundException('not found company');
    await this.companyModel.updateOne({ _id: id }, { deletedBy: { _id: user._id, email: user.email } });
    const res = await this.companyModel.softDelete({ _id: id });
    this.cache.invalidate('companies:');
    return res;
  }
}
