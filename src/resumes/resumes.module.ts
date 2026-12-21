import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ResumesService } from './resumes.service';
import { ResumesController } from './resumes.controller';
import { Resume, ResumeSchema } from './schema/resume.schema';
import { JobsModule } from 'src/jobs/jobs.module';
import { RolesModule } from 'src/roles/roles.module';

@Module({
  controllers: [ResumesController],
  providers: [ResumesService],
  imports: [
    JobsModule,
    RolesModule,
    MongooseModule.forFeature([{ name: Resume.name, schema: ResumeSchema }]),
  ],
  exports: [MongooseModule],
})
export class ResumesModule {}
