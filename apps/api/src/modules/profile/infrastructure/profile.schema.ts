import { bigint, jsonb, timestamp } from 'drizzle-orm/pg-core';
import type { ProfileSummary } from '@finscope/contracts';
import { core } from '../../../shared/db/core.schema.js';

/** The analysis job's view of a person, already reduced to ranges and ratios. One row per account. */
export const profileSummaries = core.table('profile_summaries', {
  userId: bigint({ mode: 'number' }).primaryKey(),
  summary: jsonb().$type<ProfileSummary>().notNull(),
  computedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});
