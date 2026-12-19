import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { CreateRoleDto } from './dto/create-role.dto';
import { UpdateRoleDto } from './dto/update-role.dto';
import { IUser } from 'src/users/user.interface';
import { InjectModel } from '@nestjs/mongoose';
import { Role, RoleDocument } from './schema/role.schema';
import { SoftDeleteModel } from 'src/core/soft-delete.plugin';
import mongoose from 'mongoose';
import { buildListQuery, paginateMeta } from 'src/core/query.util';
import { CacheService } from 'src/core/cache.service';
import { ADMIN_ROLE_NAMES } from 'src/auth/access.util';

export interface CachedPermission {
  _id: string;
  name: string;
  apiPath: string;
  method: string;
  module: string;
}

@Injectable()
export class RolesService {
  constructor(
    @InjectModel(Role.name)
    private roleModel: SoftDeleteModel<RoleDocument>,
    private cache: CacheService,
  ) {}

  private assertId(id: string) {
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw new BadRequestException('Role not found');
    }
  }

  async create(createRoleDto: CreateRoleDto, user: IUser) {
    const { name, description, isActive, permissions } = createRoleDto;
    const isExist = await this.roleModel.exists({ name });
    if (isExist) {
      throw new BadRequestException('Role already exists');
    }
    const newRole = await this.roleModel.create({
      name,
      description,
      isActive,
      createdBy: { _id: user._id, email: user.email },
      permissions,
    });
    return { _id: newRole?._id, id: newRole?._id, createdAt: newRole?.createdAt };
  }

  async findAll(qs: any) {
    const q = buildListQuery(qs, { defaultSort: { updatedAt: -1 }, allowedPopulate: ['permissions'] });
    const [total, result] = await Promise.all([
      this.roleModel.countDocuments(q.filter),
      this.roleModel
        .find(q.filter)
        .sort(q.sort)
        .skip(q.skip)
        .limit(q.pageSize)
        .populate(q.population)
        .select(q.projection as any)
        .lean(),
    ]);
    return { meta: paginateMeta(q, total), result };
  }

  async findOne(id: string) {
    this.assertId(id);
    const role = await this.roleModel
      .findById(id)
      .populate({ path: 'permissions', select: { _id: 1, apiPath: 1, name: 1, method: 1, module: 1 } })
      .lean();
    if (!role) throw new NotFoundException('Role not found');
    return role;
  }

  /** Danh sách permission của role, cache 60s (guard gọi ở mọi request cần quyền). */
  async getPermissionsCached(roleId?: string): Promise<CachedPermission[]> {
    if (!roleId || !mongoose.Types.ObjectId.isValid(roleId)) return [];
    const key = `perm:role:${roleId}`;
    const hit = this.cache.get<CachedPermission[]>(key);
    if (hit) return hit;
    const role: any = await this.roleModel
      .findById(roleId)
      .select('permissions isActive')
      .populate({ path: 'permissions', select: { _id: 1, apiPath: 1, name: 1, method: 1, module: 1 } })
      .lean();
    const perms: CachedPermission[] =
      role && role.isActive !== false ? (role.permissions || []).filter(Boolean) : [];
    this.cache.set(key, perms, 60000);
    return perms;
  }

  async update(id: string, updateRoleDto: UpdateRoleDto, user: IUser) {
    this.assertId(id);
    const { name, description, isActive, permissions } = updateRoleDto;
    if (name) {
      const dup = await this.roleModel.exists({ name, _id: { $ne: id } });
      if (dup) throw new BadRequestException('Role already exists');
    }
    const updated = await this.roleModel.updateOne(
      { _id: id },
      {
        name,
        description,
        isActive,
        permissions,
        updatedBy: { _id: user._id, email: user.email },
      },
    );
    if (!updated.matchedCount) throw new NotFoundException('Role not found');
    this.cache.invalidate('perm:');
    return updated;
  }

  async remove(id: string, user: IUser) {
    this.assertId(id);
    const foundRole = await this.roleModel.findById(id).lean();
    if (!foundRole) throw new NotFoundException('Role not found');
    if (ADMIN_ROLE_NAMES.includes(foundRole.name)) {
      throw new BadRequestException('Không thể xóa role ADMIN');
    }
    await this.roleModel.updateOne({ _id: id }, { deletedBy: { _id: user._id, email: user.email } });
    this.cache.invalidate('perm:');
    return this.roleModel.softDelete({ _id: id });
  }
}
