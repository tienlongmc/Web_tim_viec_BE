import { ForbiddenException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { IUser } from 'src/users/user.interface';
import { User, UserDocument } from 'src/users/schemas/user.schema';
import { Company, CompanyDocument } from 'src/companies/schemas/company.schemas';
import { Job, JobDocument } from 'src/jobs/schema/job.schema';
import { Resume, ResumeDocument } from 'src/resumes/schema/resume.schema';
import { isAdmin, isHr } from 'src/auth/access.util';
import { CacheService } from 'src/core/cache.service';

@Injectable()
export class ManagementService {
  constructor(
    @InjectModel(User.name) private userModel: Model<UserDocument>,
    @InjectModel(Company.name) private companyModel: Model<CompanyDocument>,
    @InjectModel(Job.name) private jobModel: Model<JobDocument>,
    @InjectModel(Resume.name) private resumeModel: Model<ResumeDocument>,
    private cache: CacheService,
  ) {}

  async statistic(user: IUser) {
    if (isAdmin(user)) {
      return this.cache.wrap(
        'stats:admin',
        async () => {
          const [totalUsers, totalCompanies, totalJobs, totalResumes] = await Promise.all([
            this.userModel.estimatedDocumentCount(),
            this.companyModel.countDocuments(),
            this.jobModel.countDocuments(),
            this.resumeModel.countDocuments(),
          ]);
          return { totalUsers, totalCompanies, totalJobs, totalResumes };
        },
        60000,
      );
    }

    // HR: chỉ số job và hồ sơ của công ty mình
    if (isHr(user) || user.company?._id) {
      const companyId = user.company?._id;
      if (!companyId) throw new ForbiddenException('HR account does not have a company assigned');
      const [totalJobs, totalResumes] = await Promise.all([
        this.jobModel.countDocuments({ 'company._id': companyId }),
        this.resumeModel.countDocuments({ companyId }),
      ]);
      return { totalJobs, totalResumes };
    }
    throw new ForbiddenException('No permission in here');
  }
}
