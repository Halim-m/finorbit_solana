import { bigint, bigserial, boolean, index, integer, jsonb, numeric, primaryKey, text, timestamp } from 'drizzle-orm/pg-core';
import { core } from '../../../shared/db/core.schema.js';

export const leaderboards = core.table('leaderboards', {
  id: bigserial({ mode: 'number' }).primaryKey(),
  key: text().notNull().unique(),
  title: jsonb().$type<{ tr: string; en: string }>().notNull(),
  kind: text().notNull(), // earned | metric
  metric: text(),
  unit: jsonb().$type<{ tr: string; en: string }>(),
  enabled: boolean().notNull().default(true),
  position: integer().notNull().default(0),
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

/** Scores of a metric board, written by the analysis job. 'earned' boards read the rewards instead. */
export const leaderboardScores = core.table(
  'leaderboard_scores',
  {
    boardId: bigint({ mode: 'number' }).notNull().references(() => leaderboards.id, { onDelete: 'cascade' }),
    userId: bigint({ mode: 'number' }).notNull(),
    score: numeric({ precision: 30, scale: 6 }).notNull(),
    computedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.boardId, t.userId] }), index().on(t.boardId, t.score), index().on(t.userId)],
);
