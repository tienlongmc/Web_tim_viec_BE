import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import mongoose, { HydratedDocument, Schema as MongooseSchema } from 'mongoose';
import { Company } from 'src/companies/schemas/company.schemas';
import { Job } from 'src/jobs/schema/job.schema';
import { softDeletePlugin } from 'src/core/soft-delete.plugin';

export type ResumeDocument = HydratedDocument<Resume>;

export const RESUME_STATUSES = ['PENDING', 'REVIEWING', 'APPROVED', 'REJECTED'] as const;

@Schema({ timestamps: true })
export class Resume {
  @Prop()
  email: string;

  @Prop({ type: mongoose.Schema.Types.ObjectId })
  userId: mongoose.Types.ObjectId | string;

  @Prop()
  url: string;

  @Prop()
  status: string;

  @Prop({ type: mongoose.Schema.Types.ObjectId, ref: Company.name })
  companyId: mongoose.Types.ObjectId | string;

  @Prop({ type: mongoose.Schema.Types.ObjectId, ref: Job.name })
  jobId: mongoose.Types.ObjectId | string;

  @Prop({ type: mongoose.Schema.Types.Array })
  history: {
    status: string;
    updatedAt: Date;
    updatedBy: { _id: mongoose.Types.ObjectId | string; email: string };
  }[];

  @Prop()
  deletedAt: Date;

  @Prop()
  createdAt: Date;

  @Prop()
  updatedAt: Date;

  @Prop({ default: false })
  isDeleted: boolean;

  @Prop({ type: Object })
  createdBy: { _id: mongoose.Types.ObjectId | string; email: string };

  @Prop({ type: Object })
  updatedBy: { _id: mongoose.Types.ObjectId | string; email: string };

  @Prop({ type: Object })
  deletedBy?: { _id: mongoose.Types.ObjectId | string; email: string };
}

export const ResumeSchema = SchemaFactory.createForClass(Resume);
ResumeSchema.plugin(softDeletePlugin);
ResumeSchema.index({ userId: 1, createdAt: -1 });
ResumeSchema.index({ userId: 1, jobId: 1 });
ResumeSchema.index({ companyId: 1, updatedAt: -1 });
ResumeSchema.index({ isDeleted: 1, updatedAt: -1 }); // đếm tổng chỉ bằng index
ResumeSchema.index({ updatedAt: -1 }); // danh sách quản trị: đọc đúng thứ tự, không sắp xếp trong RAM
