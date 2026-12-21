import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import mongoose, { HydratedDocument } from 'mongoose';
import { softDeletePlugin } from 'src/core/soft-delete.plugin';

export type SubscriberDocument = HydratedDocument<Subscriber>;

@Schema({ timestamps: true })
export class Subscriber {
  @Prop({ required: true, index: true })
  email: string;

  @Prop()
  name: string;

  @Prop({ type: [String], default: [] })
  skills: string[];

  @Prop({ type: Object })
  createdBy: { _id: mongoose.Types.ObjectId | string; email: string };

  @Prop({ type: Object })
  updatedBy: { _id: mongoose.Types.ObjectId | string; email: string };

  @Prop({ type: Object })
  deletedBy: { _id: mongoose.Types.ObjectId | string; email: string };

  @Prop({ default: false })
  isDeleted: boolean;

  @Prop()
  deletedAt: Date;

  @Prop()
  createdAt: Date;

  @Prop()
  updatedAt: Date;
}

export const SubscriberSchema = SchemaFactory.createForClass(Subscriber);
SubscriberSchema.plugin(softDeletePlugin);
SubscriberSchema.index({ skills: 1 });
