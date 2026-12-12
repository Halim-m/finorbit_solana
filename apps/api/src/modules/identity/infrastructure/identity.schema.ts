import { sql } from 'drizzle-orm';
import { bigserial, bigint, boolean, index, integer, text, timestamp, unique, uniqueIndex } from 'drizzle-orm/pg-core';
import { core } from '../../../shared/db/core.schema.js';

export const users = core.table(
  'users',
  {
  id: bigserial({ mode: 'number' }).primaryKey(),
  // a legacy (pre-app) account is keyed by its email until someone proves they own it
  externalId: text().unique(),
  name: text(),
  // shown on the leaderboard instead of the wallet address; unique ignoring case so nobody can pass for someone else
  nickname: text(),
  locale: text().notNull().default('tr'),
  status: text().notNull().default('active'), // active | banned | deleted
  onboardedAt: timestamp({ withTimezone: true }),
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('users_nickname_lower').on(sql`lower(${t.nickname})`)],
);

export const userIdentities = core.table(
  'user_identities',
  {
    id: bigserial({ mode: 'number' }).primaryKey(),
    userId: bigint({ mode: 'number' }).notNull().references(() => users.id, { onDelete: 'cascade' }),
    provider: text().notNull(),
    subject: text().notNull(),
    email: text(),
    // only a verified address may open the admin area; an unverified one is shown, never trusted
    emailVerified: boolean().notNull().default(false),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    lastLoginAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique('user_identities_provider_subject').on(t.provider, t.subject), index().on(t.userId)],
);

export const refreshTokens = core.table(
  'refresh_tokens',
  {
    id: bigserial({ mode: 'number' }).primaryKey(),
    userId: bigint({ mode: 'number' }).notNull().references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text().notNull().unique(),
    familyId: text().notNull(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    rotatedAt: timestamp({ withTimezone: true }),
    // a rotated token may be presented once more within the grace window (two tabs refreshing at once); the second
    // time it is a copy, and the whole family is revoked
    graceUsedAt: timestamp({ withTimezone: true }),
    revokedAt: timestamp({ withTimezone: true }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index().on(t.familyId), index().on(t.userId)],
);

/** One-time sign-in codes sent by email. Only an HMAC of the code is stored. */
export const emailCodes = core.table(
  'email_codes',
  {
    id: bigserial({ mode: 'number' }).primaryKey(),
    email: text().notNull(), // lowercase
    codeHash: text().notNull(),
    attempts: integer().notNull().default(0),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    usedAt: timestamp({ withTimezone: true }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index().on(t.email, t.createdAt)],
);

/**
 * Google and Apple ID tokens already spent on a sign-in (a hash, kept as long as such a token can live). A token copied
 * from a log, a proxy or a shared device cannot open the account a second time.
 */
export const usedIdTokens = core.table('used_id_tokens', {
  tokenHash: text().primaryKey(),
  usedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  keepUntil: timestamp({ withTimezone: true }).notNull(),
});
