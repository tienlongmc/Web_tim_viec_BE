import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import mongoose, { HydratedDocument } from 'mongoose';
import { softDeletePlugin } from 'src/core/soft-delete.plugin';

export type PermissionDocument = HydratedDocument<Permission>;

@Schema({ timestamps: true })
export class Permission {
  @Prop()
  name: string;

  @Prop()
  apiPath: string;

  @Prop()
  method: string;

  @Prop({ index: true })
  module: string;

  @Prop({ type: Object })
  createdBy: { _id: mongoose.Types.ObjectId | string; email: string };

  @Prop({ type: Object })
  updatedBy: { _id: mongoose.Types.ObjectId | string; email: string };

  @Prop({ type: Object })
  deletedBy: { _id: mongoose.Types.ObjectId | string; email: string };

  @Prop()
  createdAt: Date;

  @Prop()
  updatedAt: Date;

  @Prop({ default: false })
  isDeleted: boolean;

  @Prop()
  deletedAt: Date;
}
export const PermissionSchema = SchemaFactory.createForClass(Permission);
PermissionSchema.index({ apiPath: 1, method: 1 });
PermissionSchema.plugin(softDeletePlugin);
