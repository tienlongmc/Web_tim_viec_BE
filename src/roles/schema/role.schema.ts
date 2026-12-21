import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import mongoose, { HydratedDocument } from 'mongoose';
import { Permission } from 'src/permissions/schema/permission.schema';
import { softDeletePlugin } from 'src/core/soft-delete.plugin';

export type RoleDocument = HydratedDocument<Role>;

@Schema({ timestamps: true })
export class Role {
  @Prop({ index: true })
  name: string;

  @Prop()
  description: string;

  @Prop()
  isActive: boolean;

  @Prop({ type: [mongoose.Schema.Types.ObjectId], ref: Permission.name })
  permissions: (mongoose.Types.ObjectId | Permission)[];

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
export const RoleSchema = SchemaFactory.createForClass(Role);
RoleSchema.plugin(softDeletePlugin);
