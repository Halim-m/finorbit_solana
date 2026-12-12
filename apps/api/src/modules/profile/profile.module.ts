import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/index.js';
import { ProfileService } from './application/profile-service.js';
import { ProfileAdminController, ProfileController } from './http/profile.controller.js';
import { DrizzleProfileRepository } from './infrastructure/drizzle-profile-repository.js';
import { PROFILE_REPOSITORY } from './ports/profile-repository.js';

@Module({
  imports: [IdentityModule],
  controllers: [ProfileController, ProfileAdminController],
  providers: [ProfileService, { provide: PROFILE_REPOSITORY, useClass: DrizzleProfileRepository }],
  exports: [ProfileService],
})
export class ProfileModule {}
