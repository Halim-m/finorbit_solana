import { bigint, bigserial, boolean, index, primaryKey, text, timestamp, unique } from 'drizzle-orm/pg-core';
import { core } from '../../../shared/db/core.schema.js';

export const socialLinks = core.table(
  'social_links',
  {
    userId: bigint({ mode: 'number' }).notNull(),
    provider: text().notNull(), // telegram | x
    externalId: text().notNull(), // Telegram user id, or X username in lowercase
    subject: text(), // X: the numeric user id, which survives a username change (null for links made before "Sign in with X")
    label: text(), // what the person sees: Telegram "@username" or their name (null for Telegram links made before it was kept)
    verifiedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.provider] }),
    unique('social_links_external').on(t.provider, t.externalId),
    unique('social_links_subject').on(t.provider, t.subject),
  ],
);

export const socialChallenges = core.table(
  'social_challenges',
  {
    userId: bigint({ mode: 'number' }).notNull(),
    provider: text().notNull(),
    code: text().notNull(),
    payload: text(), // Telegram: the account waiting to be confirmed; X: the request token secret and the page to return to
    expiresAt: timestamp({ withTimezone: true }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.provider] }), unique('social_challenges_code').on(t.code)],
);

export const campaignRequirements = core.table(
  'campaign_requirements',
  {
    id: bigserial({ mode: 'number' }).primaryKey(),
    campaignId: bigint({ mode: 'number' }).notNull(),
    kind: text().notNull(), // telegram_join | x_follow
    target: text().notNull(), // channel username or X username, without @
  },
  (t) => [index().on(t.campaignId), unique('campaign_requirements_unique').on(t.campaignId, t.kind, t.target)],
);

export const requirementChecks = core.table(
  'requirement_checks',
  {
    requirementId: bigint({ mode: 'number' }).notNull().references(() => campaignRequirements.id, { onDelete: 'cascade' }),
    userId: bigint({ mode: 'number' }).notNull(),
    ok: boolean().notNull(),
    checkedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.requirementId, t.userId] }), index().on(t.userId)],
);
