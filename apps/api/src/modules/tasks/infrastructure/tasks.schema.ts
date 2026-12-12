import { sql } from 'drizzle-orm';
import { bigint, bigserial, boolean, index, integer, numeric, primaryKey, jsonb, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';
import { core } from '../../../shared/db/core.schema.js';

/** An extra reward after a campaign: hold a token for some days. */
export const campaignTasks = core.table(
  'campaign_tasks',
  {
    id: bigserial({ mode: 'number' }).primaryKey(),
    campaignId: bigint({ mode: 'number' }).notNull(),
    title: jsonb().$type<{ tr: string; en: string }>().notNull(),
    body: jsonb().$type<{ tr: string; en: string }>().notNull(),
    tokenAddress: text().notNull(), // the SPL mint on Solana mainnet, base58 as given
    minAmount: numeric({ precision: 36, scale: 18 }).notNull(),
    holdDays: integer().notNull(),
    bonus: numeric({ precision: 24, scale: 6 }).notNull(),
    enabled: boolean().notNull().default(true),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index().on(t.campaignId)],
);

export const taskProgress = core.table(
  'task_progress',
  {
    taskId: bigint({ mode: 'number' }).notNull().references(() => campaignTasks.id, { onDelete: 'cascade' }),
    userId: bigint({ mode: 'number' }).notNull(),
    status: text().notNull(), // holding | completed | broken
    address: text().notNull(), // the proven wallet that held the minimum when it began
    startedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    lastCheckedAt: timestamp({ withTimezone: true }),
    completedAt: timestamp({ withTimezone: true }),
    brokenAt: timestamp({ withTimezone: true }),
    paidTx: text(),
  },
  (t) => [
    primaryKey({ columns: [t.taskId, t.userId] }), index().on(t.status), index().on(t.userId),
    // the same wallet cannot back two people in one task (a race past the check in start() fails here)
    uniqueIndex('task_progress_one_wallet').on(t.taskId, t.address).where(sql`${t.status} <> 'broken'`),
  ],
);
