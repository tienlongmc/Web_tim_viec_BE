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
// Sắp xếp mới nhất: index bắt đầu bằng trường sắp xếp để MongoDB đọc đúng thứ tự và dừng ngay khi đủ 1 trang.
// (Index { isDeleted, isActive, updatedAt } cũ không dùng được để sắp xếp vì điều kiện `$ne` tách thành 2 khoảng,
//  nên MongoDB phải sắp xếp toàn bộ job trong RAM ở mỗi request.)
JobSchema.index({ updatedAt: -1 });
JobSchema.index({ createdAt: -1 });
// Đếm tổng (phân trang) chỉ bằng index cho danh sách công khai và trang quản trị
JobSchema.index({ isDeleted: 1, isActive: 1, endDate: 1 });
JobSchema.index({ skills: 1, updatedAt: -1 });
JobSchema.index({ location: 1, updatedAt: -1 });
JobSchema.index({ salary: -1 });
JobSchema.index({ 'company._id': 1, updatedAt: -1 });
JobSchema.index({ category: 1 });
JobSchema.index({ endDate: 1 });
JobSchema.index({ name: 1 });
// Tìm theo từ khoá (?q= và POST /jobs/search): text index trên tên job, kỹ năng, tên công ty.
// default_language 'none': không cắt đuôi từ theo tiếng Anh, hợp với tiếng Việt; vẫn không phân biệt hoa thường/dấu.
// language_override trỏ tới trường không tồn tại để job không bao giờ bị đổi ngôn ngữ phân tích.
JobSchema.index(
  { name: 'text', skills: 'text', 'company.name': 'text' },
  { name: 'job_text_search', default_language: 'none', language_override: 'textSearchLanguage' },
);
// Dò chuỗi con trên index khi không có job nào khớp nguyên từ (xem job-keyword.ts)
JobSchema.index({ 'company.name': 1 });
