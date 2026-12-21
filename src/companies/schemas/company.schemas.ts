import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import mongoose, { HydratedDocument } from 'mongoose';
import { softDeletePlugin } from 'src/core/soft-delete.plugin';

export type CompanyDocument = HydratedDocument<Company>;

@Schema({ timestamps: true })
export class Company {
  @Prop({ required: true })
  name: string;

  @Prop()
  address: string;

  @Prop()
  description: string;

  @Prop()
  logo: string;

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

export const CompanySchema = SchemaFactory.createForClass(Company);
CompanySchema.plugin(softDeletePlugin);
CompanySchema.index({ isDeleted: 1, updatedAt: -1 }); // đếm tổng chỉ bằng index
CompanySchema.index({ updatedAt: -1 }); // danh sách: đọc đúng thứ tự, không sắp xếp trong RAM
CompanySchema.index({ name: 1 });
