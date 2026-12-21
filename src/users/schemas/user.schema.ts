import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import mongoose, { HydratedDocument } from 'mongoose';
import { Role } from 'src/roles/schema/role.schema';

export type UserDocument = HydratedDocument<User>;

@Schema({ _id: false })
export class UserCv {
  @Prop()
  name: string;

  @Prop()
  url: string;

  @Prop({ default: () => new Date() })
  uploadedAt: Date;
}
const UserCvSchema = SchemaFactory.createForClass(UserCv);

/**
 * Một phiên đăng nhập (một thiết bị/trình duyệt). Refresh token là JWT được ký lại từ các trường này
 * (sid + n + rotatedAt + expiresAt) nên DB KHÔNG lưu token; lộ DB cũng không dùng được để đăng nhập.
 */
@Schema({ _id: false })
export class RefreshSession {
  /** Mã phiên (ngẫu nhiên). */
  @Prop({ required: true })
  sid: string;

  /** Bộ đếm xoay vòng: tăng 1 mỗi lần cấp refresh token mới. */
  @Prop({ required: true, default: 0 })
  n: number;

  /** Thời điểm cấp token hiện tại (iat). */
  @Prop({ required: true })
  rotatedAt: Date;

  @Prop({ required: true })
  expiresAt: Date;

  @Prop()
  createdAt: Date;

  @Prop()
  userAgent: string;
}
const RefreshSessionSchema = SchemaFactory.createForClass(RefreshSession);

@Schema({ timestamps: true })
export class User {
  @Prop()
  name: string;

  @Prop({ required: true, index: true })
  email: string;

  /** Không bao giờ trả ra ngoài (select: false). Chỉ lấy bằng .select('+password') khi kiểm tra mật khẩu. */
  @Prop({ required: true, select: false })
  password: string;

  @Prop()
  age: number;

  @Prop()
  gender: string;

  @Prop()
  address: string;

  @Prop({ type: Object })
  company: {
    _id: mongoose.Schema.Types.ObjectId | string;
    name: string;
  };

  @Prop({ type: mongoose.Schema.Types.ObjectId, ref: Role.name, index: true })
  role: mongoose.Types.ObjectId;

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

  // ----- Kích hoạt tài khoản / đặt lại mật khẩu (ẩn, select: false) -----
  @Prop({ select: false })
  codeId: string;

  @Prop({ select: false })
  codeExpiredAt: Date;

  /** Hash (bcrypt) của mã đặt lại mật khẩu. */
  @Prop({ select: false })
  resetCode: string;

  @Prop({ select: false })
  resetCodeExpiredAt: Date;

  /** Số lần nhập sai mã liên tiếp và thời điểm được thử lại (chống dò mã 6 số). */
  @Prop({ select: false, default: 0 })
  codeAttempts: number;

  @Prop({ select: false })
  codeLockedUntil: Date;

  // ----- Phiên đăng nhập -----
  @Prop({ type: [RefreshSessionSchema], default: undefined, select: false })
  refreshSessions: RefreshSession[];

  /** Dạng cũ (bản trước lưu nguyên refresh token). Chỉ đọc để chuyển phiên cũ sang dạng mới rồi xoá. */
  @Prop({ select: false })
  refreshToken: string;

  @Prop()
  isActive: boolean;

  @Prop()
  avatar: string;

  @Prop({ type: [{ type: mongoose.Schema.Types.ObjectId, ref: User.name }], default: [] })
  connected: mongoose.Types.ObjectId[];

  // ----- Hồ sơ ứng viên -----
  @Prop()
  phone: string;

  @Prop({ type: [String], default: undefined })
  skills: string[];

  @Prop()
  experience: string;

  @Prop()
  education: string;

  @Prop()
  expectedSalary: number;

  @Prop({ type: [UserCvSchema], default: undefined })
  cvs: UserCv[];

  @Prop({ type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Job' }], default: undefined, select: false })
  savedJobs: mongoose.Types.ObjectId[];
}

export const UserSchema = SchemaFactory.createForClass(User);
UserSchema.index({ updatedAt: -1 });
UserSchema.index({ createdAt: -1 });
