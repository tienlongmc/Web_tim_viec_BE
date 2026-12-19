import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { CreatePermissionDto } from './dto/create-permission.dto';
import { UpdatePermissionDto } from './dto/update-permission.dto';
import { IUser } from 'src/users/user.interface';
import { InjectModel } from '@nestjs/mongoose';
import { Permission, PermissionDocument } from './schema/permission.schema';
import { SoftDeleteModel } from 'src/core/soft-delete.plugin';
import mongoose from 'mongoose';
import { buildListQuery, paginateMeta } from 'src/core/query.util';
import { CacheService } from 'src/core/cache.service';

@Injectable()
export class PermissionsService {
  constructor(
    @InjectModel(Permission.name)
    private permissionModel: SoftDeleteModel<PermissionDocument>,
    private cache: CacheService,
  ) {}

  private assertId(id: string) {
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw new BadRequestException('Permission not found');
    }
  }

  async create(dto: CreatePermissionDto, user: IUser) {
    const { name, apiPath, method, module } = dto;
    const isExist = await this.permissionModel.exists({ apiPath, method });
    if (isExist) {
      throw new BadRequestException(`Permission với apiPath=${apiPath}, method=${method} đã tồn tại`);
    }
    const newPermission = await this.permissionModel.create({
      name,
      apiPath,
      method,
      module,
      createdBy: { _id: user._id, email: user.email },
    });
    return { _id: newPermission?._id, id: newPermission?._id, createdAt: newPermission?.createdAt };
  }

  async findAll(qs: any) {
    const q = buildListQuery(qs, { defaultSort: { updatedAt: -1 }, maxPageSize: 500 });
    const [total, result] = await Promise.all([
      this.permissionModel.countDocuments(q.filter),
      this.permissionModel
        .find(q.filter)
        .sort(q.sort)
        .skip(q.skip)
        .limit(q.pageSize)
        .select(q.projection as any)
        .lean(),
    ]);
    return { meta: paginateMeta(q, total), result };
  }

  async findOne(id: string) {
    this.assertId(id);
    const p = await this.permissionModel.findById(id).lean();
    if (!p) throw new NotFoundException('Permission not found');
    return p;
  }

  async update(id: string, dto: UpdatePermissionDto, user: IUser) {
    this.assertId(id);
    const { module, method, apiPath, name } = dto;
    const updated = await this.permissionModel.updateOne(
      { _id: id },
      { module, method, apiPath, name, updatedBy: { _id: user._id, email: user.email } },
    );
    if (!updated.matchedCount) throw new NotFoundException('Permission not found');
    this.cache.invalidate('perm:');
    return updated;
  }

  async remove(id: string, user: IUser) {
    this.assertId(id);
    const found = await this.permissionModel.exists({ _id: id });
    if (!found) throw new NotFoundException('Permission not found');
    await this.permissionModel.updateOne({ _id: id }, { deletedBy: { _id: user._id, email: user.email } });
    this.cache.invalidate('perm:');
    return this.permissionModel.softDelete({ _id: id });
  }
}
