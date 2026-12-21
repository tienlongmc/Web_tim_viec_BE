import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import mongoose, { HydratedDocument } from 'mongoose';
import { softDeletePlugin } from 'src/core/soft-delete.plugin';

export type JobDocument = HydratedDocument<Job>;

export const WORK_TYPES = ['FULL_TIME', 'PART_TIME', 'REMOTE', 'INTERN', 'FREELANCE'] as const;

@Schema({ timestamps: true })
export class Job {
  @Prop()
  name: string;

  @Prop()
  slug: string;

  @Prop({ required: true })
  skills: string[];

  @Prop({ type: Object })
  company: {
    _id: mongoose.Schema.Types.ObjectId | string;
    name: string;
    logo: string;
  };

  @Prop()
  location: string;

  /** Lương (giữ trường cũ cho FE hiện tại). */
  @Prop()
  salary: number;

  @Prop()
  salaryMin: number;

  @Prop()
  salaryMax: number;

  @Prop()
  salaryNegotiable: boolean;

  /** Số năm kinh nghiệm yêu cầu. */
  @Prop()
  experience: number;

  @Prop()
  workType: string;

  @Prop()
  category: string;

  @Prop()
  quantity: number;

  @Prop()
  level: string;

  @Prop()
  description: string;

  @Prop()
  benefits: string;

  @Prop()
  requirements: string;

  @Prop()
  startDate: Date;

  @Prop()
  endDate: Date;

  @Prop()
  isActive: boolean;

  @Prop({ type: Object })
  createdBy: { _id: mongoose.Schema.Types.ObjectId; email: string };

  @Prop({ type: Object })
  updatedBy: { _id: mongoose.Schema.Types.ObjectId; email: string };

  @Prop({ type: Object })
  deletedBy: { _id: mongoose.Schema.Types.ObjectId; email: string };

  @Prop()
  createdAt: Date;

  @Prop()
  updatedAt: Date;

  @Prop({ default: false })
  isDeleted: boolean;

  @Prop()
  deletedAt: Date;
}

export const JobSchema = SchemaFactory.createForClass(Job);
JobSchema.plugin(softDeletePlugin);

// Index cho danh sách / tìm việc (theo thời gian, kỹ năng, địa điểm, lương, công ty)
JobSchema.index({ isDeleted: 1, isActive: 1, updatedAt: -1 });
JobSchema.index({ isDeleted: 1, isActive: 1, createdAt: -1 });
JobSchema.index({ skills: 1, updatedAt: -1 });
JobSchema.index({ location: 1, updatedAt: -1 });
JobSchema.index({ salary: -1 });
JobSchema.index({ 'company._id': 1, updatedAt: -1 });
JobSchema.index({ category: 1 });
JobSchema.index({ endDate: 1 });
JobSchema.index({ name: 1 });
