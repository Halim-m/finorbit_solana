import { sql } from 'drizzle-orm';
import { bigserial, index, jsonb, text, timestamp } from 'drizzle-orm/pg-core';
import { core } from '../db/core.schema.js';

/**
 * Domain events, written in the same transaction as the change they describe and
 * relayed to the queue afterwards, so an event can neither be lost nor announce a
 * change that rolled back.
 */
export const outboxEvents = core.table(
  'outbox_events',
  {
    id: bigserial({ mode: 'number' }).primaryKey(),
    type: text().notNull(),
    payload: jsonb().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    publishedAt: timestamp({ withTimezone: true }),
  },
  (t) => [index('outbox_events_unpublished').on(t.id).where(sql`${t.publishedAt} is null`)],
);
