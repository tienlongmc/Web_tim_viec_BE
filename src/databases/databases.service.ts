import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { User, UserDocument } from 'src/users/schemas/user.schema';
import { UsersService } from 'src/users/users.service';
import { ADMIN_ROLE, INIT_PERMISSIONS, USER_ROLE } from './sample';
import { Role, RoleDocument } from 'src/roles/schema/role.schema';
import { Permission, PermissionDocument } from 'src/permissions/schema/permission.schema';

/** Tạo dữ liệu khởi tạo (permission, role, tài khoản admin) khi SHOULD_INIT=true và DB còn trống. */
@Injectable()
export class DatabasesService implements OnModuleInit {
  private readonly logger = new Logger(DatabasesService.name);

  constructor(
    @InjectModel(User.name) private userModel: Model<UserDocument>,
    @InjectModel(Permission.name) private permissionModel: Model<PermissionDocument>,
    @InjectModel(Role.name) private roleModel: Model<RoleDocument>,
    private configService: ConfigService,
    private userService: UsersService,
  ) {}

  async onModuleInit() {
    // Trước đây Boolean("false") === true nên luôn chạy; nay phải đúng chuỗi "true"
    if (String(this.configService.get('SHOULD_INIT')).toLowerCase() !== 'true') return;
    await this.seed();
  }

  async seed() {
    const [countUser, countPermission, countRole] = await Promise.all([
      this.userModel.countDocuments({}),
      this.permissionModel.countDocuments({}),
      this.roleModel.countDocuments({}),
    ]);

    if (countPermission === 0) {
      await this.permissionModel.insertMany(INIT_PERMISSIONS);
    }

    if (countRole === 0) {
      const permissions = await this.permissionModel.find({}).select('_id').lean();
      await this.roleModel.insertMany([
        {
          name: ADMIN_ROLE,
          description: 'Admin thì full quyền',
          isActive: true,
          permissions: permissions.map((p) => p._id),
        },
        { name: USER_ROLE, description: 'Người dùng/Ứng viên sử dụng hệ thống', isActive: true, permissions: [] },
      ]);
    }

    if (countUser === 0) {
      const initPassword =
        this.configService.get<string>('INIT_PASSWORD') || this.configService.get<string>('INIT_PASSQWORD');
      if (!initPassword) {
        this.logger.warn('Bỏ qua tạo tài khoản mẫu: chưa đặt INIT_PASSWORD');
        return;
      }
      const adminRole = await this.roleModel.findOne({ name: ADMIN_ROLE }).lean();
      const userRole = await this.roleModel.findOne({ name: USER_ROLE }).lean();
      const password = await this.userService.getHashPassword(initPassword);
      await this.userModel.insertMany([
        {
          name: "I'm admin",
          email: 'admin@gmail.com',
          password,
          age: 69,
          gender: 'MALE',
          address: 'VietNam',
          role: adminRole?._id,
          isActive: true,
        },
        {
          name: "I'm normal user",
          email: 'user@gmail.com',
          password,
          age: 69,
          gender: 'MALE',
          address: 'VietNam',
          role: userRole?._id,
          isActive: true,
        },
      ]);
    }

    if (countUser > 0 && countRole > 0 && countPermission > 0) {
      this.logger.log('>>> ALREADY INIT SAMPLE DATA...');
    }
  }
}
