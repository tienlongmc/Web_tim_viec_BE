import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import mongoose from 'mongoose';
import { Subscriber, SubscriberDocument } from './schemas/subscriber.schema';
import { CreateSubscriberDto, UpdateSubscriberDto } from './dto/subscriber.dto';
import { SoftDeleteModel } from 'src/core/soft-delete.plugin';
import { IUser } from 'src/users/user.interface';
import { buildListQuery, paginateMeta } from 'src/core/query.util';

@Injectable()
export class SubscribersService {
  constructor(
    @InjectModel(Subscriber.name)
    private subscriberModel: SoftDeleteModel<SubscriberDocument>,
  ) {}

  private assertId(id: string) {
    if (!mongoose.Types.ObjectId.isValid(id)) throw new NotFoundException('not found subscriber');
  }

  async create(dto: CreateSubscriberDto, user: IUser) {
    if (await this.subscriberModel.exists({ email: dto.email })) {
      throw new BadRequestException(`Email ${dto.email} đã đăng ký nhận tin`);
    }
    const s = await this.subscriberModel.create({
      ...dto,
      createdBy: { _id: user._id, email: user.email },
    });
    return { _id: s._id, createdAt: s.createdAt };
  }

  async findAll(qs: any) {
    const q = buildListQuery(qs, { defaultSort: { updatedAt: -1 } });
    const [total, result] = await Promise.all([
      this.subscriberModel.countDocuments(q.filter),
      this.subscriberModel
        .find(q.filter)
        .sort(q.sort)
        .skip(q.skip)
        .limit(q.pageSize)
        .select(q.projection as any)
        .lean(),
    ]);
    return { meta: paginateMeta(q, total), result };
  }

  async findOne(id: string) {
    this.assertId(id);
    const s = await this.subscriberModel.findById(id).lean();
    if (!s) throw new NotFoundException('not found subscriber');
    return s;
  }

  /** Kỹ năng đang đăng ký của chính người dùng (FE: POST /subscribers/skills). */
  getSkills(user: IUser) {
    return this.subscriberModel.findOne({ email: user.email }).select('email name skills').lean();
  }

  /** Upsert theo email của tài khoản đang đăng nhập (không cho sửa hộ người khác). */
  upsertMine(dto: UpdateSubscriberDto, user: IUser) {
    const by = { _id: user._id, email: user.email };
    return this.subscriberModel
      .findOneAndUpdate(
        { email: user.email },
        {
          $set: { skills: dto.skills, name: dto.name || user.name, updatedBy: by },
          $setOnInsert: { email: user.email, createdBy: by },
        },
        { upsert: true, new: true },
      )
      .lean();
  }

  async remove(id: string, user: IUser) {
    this.assertId(id);
    if (!(await this.subscriberModel.exists({ _id: id }))) throw new NotFoundException('not found subscriber');
    await this.subscriberModel.updateOne({ _id: id }, { deletedBy: { _id: user._id, email: user.email } });
    return this.subscriberModel.softDelete({ _id: id });
  }
}
