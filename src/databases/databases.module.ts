import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { DatabasesService } from './databases.service';
import { Permission, PermissionSchema } from 'src/permissions/schema/permission.schema';
import { UsersModule } from 'src/users/users.module';
import { RolesModule } from 'src/roles/roles.module';

@Module({
  providers: [DatabasesService],
  imports: [
    UsersModule,
    RolesModule,
    MongooseModule.forFeature([{ name: Permission.name, schema: PermissionSchema }]),
  ],
  exports: [DatabasesService],
})
export class DatabasesModule {}
