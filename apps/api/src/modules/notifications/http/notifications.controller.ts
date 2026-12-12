import { Controller, Get, HttpCode, Post, UseGuards } from '@nestjs/common';
import type { NotificationList } from '@finscope/contracts';
import { AuthGuard, CurrentUser, type AuthUser } from '../../identity/index.js';
import { Notifier } from '../application/notifier.js';

@Controller('notifications')
@UseGuards(AuthGuard)
export class NotificationsController {
  constructor(private readonly notifier: Notifier) {}

  @Get()
  list(@CurrentUser() user: AuthUser): Promise<NotificationList> {
    return this.notifier.list(user.id);
  }

  @Post('read')
  @HttpCode(204)
  async read(@CurrentUser() user: AuthUser): Promise<void> {
    await this.notifier.markAllRead(user.id);
  }
}
