import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import type { NotificationList } from '@finscope/contracts';
import { EVENT_BUS, type EventBus } from '../../../shared/kernel/events.js';
import { NOTIFICATION_REPOSITORY, type NewNotification, type NotificationRepository } from '../ports/notification-repository.js';

/** The one way any module tells a person something: it lands in their in-app list (and later reaches their phone). */
@Injectable()
export class Notifier implements OnModuleInit {
  constructor(
    @Inject(NOTIFICATION_REPOSITORY) private readonly repo: NotificationRepository,
    @Inject(EVENT_BUS) private readonly events: EventBus,
  ) {}

  onModuleInit(): void {
    this.events.on('account.deleted', ({ userId }) => this.repo.deleteForUser(userId));
    this.events.on('account.merged', ({ fromUserId, intoUserId }) => this.repo.moveAccount(fromUserId, intoUserId));
  }

  send(input: NewNotification): Promise<void> {
    return this.repo.insert(input);
  }

  async list(userId: number): Promise<NotificationList> {
    const { unread, items } = await this.repo.listForUser(userId, 50);
    return { unread, notifications: items };
  }

  markAllRead(userId: number): Promise<void> {
    return this.repo.markAllRead(userId);
  }
}
