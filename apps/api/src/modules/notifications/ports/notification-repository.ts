import type { NotificationItem } from '@finscope/contracts';

export interface NewNotification {
  userId: number;
  kind: string;
  title: { tr: string; en: string };
  body: { tr: string; en: string };
  link?: string | undefined;
}

export interface NotificationRepository {
  insert(input: NewNotification): Promise<void>;
  listForUser(userId: number, limit: number): Promise<{ unread: number; items: NotificationItem[] }>;
  markAllRead(userId: number): Promise<void>;
  deleteForUser(userId: number): Promise<void>;
  /** Merging accounts: what the old account holds becomes the keeper's. */
  moveAccount(fromUserId: number, intoUserId: number): Promise<void>;
}

export const NOTIFICATION_REPOSITORY = Symbol('NotificationRepository');
