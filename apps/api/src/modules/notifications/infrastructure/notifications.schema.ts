import { bigint, bigserial, index, jsonb, text, timestamp } from 'drizzle-orm/pg-core';
import { core } from '../../../shared/db/core.schema.js';

/** In-app notifications. A push to a phone is a later channel over the same rows. */
export const notifications = core.table(
  'notifications',
  {
    id: bigserial({ mode: 'number' }).primaryKey(),
    userId: bigint({ mode: 'number' }).notNull(),
    kind: text().notNull(),
    title: jsonb().$type<{ tr: string; en: string }>().notNull(),
    body: jsonb().$type<{ tr: string; en: string }>().notNull(),
    link: text(),
    readAt: timestamp({ withTimezone: true }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index().on(t.userId, t.createdAt)],
);
