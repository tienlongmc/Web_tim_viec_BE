import { Model, Schema } from 'mongoose';

/**
 * Plugin xoá mềm thay cho thư viện soft-delete-plugin-mongoose (bị phụ thuộc mongoose 7 có lỗ hổng).
 *  - Model.softDelete(filter): đánh dấu isDeleted=true, deletedAt=now
 *  - Mọi truy vấn find/findOne/count/update tự loại bản ghi đã xoá,
 *    trừ khi điều kiện đã chỉ định isDeleted hoặc gọi .setOptions({ withDeleted: true })
 */
export interface SoftDeleteModel<T> extends Model<T> {
  softDelete(filter: Record<string, any>): Promise<{ deleted: number }>;
  restore(filter: Record<string, any>): Promise<{ restored: number }>;
}

const QUERY_HOOKS = [
  'find',
  'findOne',
  'findOneAndUpdate',
  'countDocuments',
  'updateOne',
  'updateMany',
] as const;

export function softDeletePlugin(schema: Schema) {
  if (!schema.path('isDeleted')) {
    schema.add({ isDeleted: { type: Boolean, default: false } });
  }
  if (!schema.path('deletedAt')) {
    schema.add({ deletedAt: { type: Date, default: null } });
  }

  for (const hook of QUERY_HOOKS) {
    schema.pre(hook as any, function (this: any, next: () => void) {
      const opts = this.getOptions ? this.getOptions() : {};
      const cond = this.getFilter ? this.getFilter() : {};
      if (!opts.withDeleted && !Object.prototype.hasOwnProperty.call(cond, 'isDeleted')) {
        this.where({ isDeleted: { $ne: true } });
      }
      next();
    });
  }

  schema.pre('aggregate', function (this: any, next: () => void) {
    const opts = this.options || {};
    if (!opts.withDeleted) {
      this.pipeline().unshift({ $match: { isDeleted: { $ne: true } } });
    }
    next();
  });

  schema.statics.softDelete = async function (filter: Record<string, any>) {
    const res = await this.updateMany(
      { ...filter, isDeleted: { $ne: true } },
      { $set: { isDeleted: true, deletedAt: new Date() } },
    );
    return { deleted: res.modifiedCount };
  };

  schema.statics.restore = async function (filter: Record<string, any>) {
    const res = await this.updateMany(
      { ...filter, isDeleted: true },
      { $set: { isDeleted: false, deletedAt: null } },
    );
    return { restored: res.modifiedCount };
  };
}
