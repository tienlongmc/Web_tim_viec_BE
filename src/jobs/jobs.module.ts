import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { JobsService } from './jobs.service';
import { JobsController } from './jobs.controller';
import { Job, JobSchema } from './schema/job.schema';
import { RolesModule } from 'src/roles/roles.module';

@Module({
  controllers: [JobsController],
  imports: [RolesModule, MongooseModule.forFeature([{ name: Job.name, schema: JobSchema }])],
  providers: [JobsService],
  exports: [JobsService, MongooseModule],
})
export class JobsModule {}
