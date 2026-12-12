import { bigint, bigserial, index, text, timestamp } from 'drizzle-orm/pg-core';
import { core } from '../../../shared/db/core.schema.js';

/** Data corrections, complaints and suggestions from people; the team answers from the admin panel. */
export const supportRequests = core.table(
  'support_requests',
  {
    id: bigserial({ mode: 'number' }).primaryKey(),
    userId: bigint({ mode: 'number' }).notNull(),
    kind: text().notNull(), // data_correction | complaint | suggestion | other
    status: text().notNull().default('open'), // open | reviewing | resolved | rejected
    token: text(),
    network: text(),
    txHash: text(),
    message: text().notNull(),
    reply: text(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index().on(t.userId, t.createdAt), index().on(t.status, t.createdAt)],
);
