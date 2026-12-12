import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/index.js';
import { Notifier } from './application/notifier.js';
import { NotificationsController } from './http/notifications.controller.js';
import { DrizzleNotificationRepository } from './infrastructure/drizzle-notification-repository.js';
import { NOTIFICATION_REPOSITORY } from './ports/notification-repository.js';

@Module({
  imports: [IdentityModule],
  controllers: [NotificationsController],
  providers: [Notifier, { provide: NOTIFICATION_REPOSITORY, useClass: DrizzleNotificationRepository }],
  exports: [Notifier],
})
export class NotificationsModule {}
