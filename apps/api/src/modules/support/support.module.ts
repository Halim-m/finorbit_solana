import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/index.js';
import { NotificationsModule } from '../notifications/index.js';
import { SupportService } from './application/support-service.js';
import { SupportAdminController, SupportController } from './http/support.controller.js';
import { DrizzleSupportRepository } from './infrastructure/drizzle-support-repository.js';
import { SUPPORT_REPOSITORY } from './ports/support-repository.js';

@Module({
  imports: [IdentityModule, NotificationsModule],
  controllers: [SupportController, SupportAdminController],
  providers: [SupportService, { provide: SUPPORT_REPOSITORY, useClass: DrizzleSupportRepository }],
})
export class SupportModule {}
