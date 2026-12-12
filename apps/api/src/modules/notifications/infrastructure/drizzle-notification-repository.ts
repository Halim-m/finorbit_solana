import { Injectable } from '@nestjs/common';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { DbContext } from '../../../shared/db/transaction-context.js';
import type { NewNotification, NotificationRepository } from '../ports/notification-repository.js';
import { notifications } from './notifications.schema.js';

@Injectable()
export class DrizzleNotificationRepository implements NotificationRepository {
  constructor(private readonly context: DbContext) {}
  private get db() {
    return this.context.current();
  }

  async insert(input: NewNotification) {
    await this.db.insert(notifications).values({
      userId: input.userId, kind: input.kind, title: input.title, body: input.body, link: input.link ?? null,
    });
  }

  async listForUser(userId: number, limit: number) {
    const rows = await this.db.select().from(notifications).where(eq(notifications.userId, userId)).orderBy(desc(notifications.createdAt)).limit(limit);
    const [{ n } = { n: 0 }] = await this.db.select({ n: sql<number>`count(*)::int` }).from(notifications)
      .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
    return {
      unread: n,
      items: rows.map((r) => ({
        id: r.id, kind: r.kind, title: r.title, body: r.body, link: r.link, read: r.readAt !== null, createdAt: r.createdAt.toISOString(),
      })),
    };
  }

  async markAllRead(userId: number) {
    await this.db.update(notifications).set({ readAt: sql`now()` }).where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
  }

  async deleteForUser(userId: number) {
    await this.db.delete(notifications).where(eq(notifications.userId, userId));
  }

  async moveAccount(fromUserId: number, intoUserId: number) {
    await this.db.update(notifications).set({ userId: intoUserId }).where(eq(notifications.userId, fromUserId));
  }
}
