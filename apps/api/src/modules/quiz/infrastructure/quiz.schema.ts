import { sql } from 'drizzle-orm';
import { bigint, bigserial, boolean, index, integer, jsonb, text, timestamp, unique } from 'drizzle-orm/pg-core';
import { core } from '../../../shared/db/core.schema.js';
import type { HoldingSnapshot } from '../domain/participation.js';

// campaign and user ids are plain numbers: this module never reads another module's tables
export const participations = core.table(
  'participations',
  {
    id: bigserial({ mode: 'number' }).primaryKey(),
    campaignId: bigint({ mode: 'number' }).notNull(),
    userId: bigint({ mode: 'number' }).notNull(),
    tierId: bigint({ mode: 'number' }),
    startedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    questionOrder: jsonb().$type<number[]>().notNull(),
    optionOrders: jsonb().$type<Record<string, number[]>>().notNull(),
    currentIndex: integer().notNull().default(0),
    servedAt: timestamp({ withTimezone: true }),
    lockoutUntil: timestamp({ withTimezone: true }),
    wrongAnswers: integer().notNull().default(0),
    completedAt: timestamp({ withTimezone: true }),
    outcome: text(), // won | full | done | disqualified
    slotNo: integer(),
    flags: jsonb().$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    // holding campaigns: the valuation the tier was given on (wallets, amount, CoinGecko price, value, when)
    holding: jsonb().$type<HoldingSnapshot>(),
  },
  (t) => [unique('participations_campaign_user').on(t.campaignId, t.userId), index().on(t.userId)],
);

export const answers = core.table(
  'answers',
  {
    id: bigserial({ mode: 'number' }).primaryKey(),
    participationId: bigint({ mode: 'number' }).notNull().references(() => participations.id, { onDelete: 'cascade' }),
    questionId: bigint({ mode: 'number' }).notNull(),
    idemKey: text().notNull(),
    optionIndex: integer().notNull(),
    correct: boolean().notNull(),
    answeredAt: timestamp({ withTimezone: true }).notNull(),
    latencyMs: integer(),
    response: jsonb().notNull(),
  },
  // a retried request (same key) gets the stored response instead of a second attempt
  (t) => [unique('answers_participation_idem').on(t.participationId, t.idemKey)],
);
