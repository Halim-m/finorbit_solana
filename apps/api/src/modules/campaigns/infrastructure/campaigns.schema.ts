import { sql } from 'drizzle-orm';
import {
  bigint,
  bigserial,
  boolean,
  check,
  index,
  integer,
  jsonb,
  numeric,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { core } from '../../../shared/db/core.schema.js';
import type { Localized } from '../domain/campaign.js';

export const campaigns = core.table(
  'campaigns',
  {
    id: bigserial({ mode: 'number' }).primaryKey(),
    title: jsonb().$type<Localized>().notNull(),
    blurb: jsonb().$type<Localized>(),
    sponsor: text(),
    isOnboarding: boolean().notNull().default(false),
    status: text().notNull().default('draft'), // draft | published | closed
    opensAt: timestamp({ withTimezone: true }),
    closesAt: timestamp({ withTimezone: true }),
    claimDeadline: timestamp({ withTimezone: true }),
    publishedAt: timestamp({ withTimezone: true }),
    penaltySeconds: integer().notNull().default(30),
    coverUrl: text(),
    videoUrl: text(),
    tokenAddress: text(), // the token's Solana mint, as given (base58 is case-sensitive)
    eligibility: text().notNull().default('list'), // list | holding | segment
    audience: text().notNull().default('all'), // all | eligible: who the campaign is listed to
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // every new participant is sent to the one live intro campaign
    uniqueIndex('campaigns_one_live_onboarding')
      .on(t.isOnboarding)
      .where(sql`${t.isOnboarding} and ${t.status} = 'published'`),
  ],
);

export const campaignTiers = core.table(
  'campaign_tiers',
  {
    id: bigserial({ mode: 'number' }).primaryKey(),
    campaignId: bigint({ mode: 'number' }).notNull().references(() => campaigns.id, { onDelete: 'cascade' }),
    position: integer().notNull(),
    name: text().notNull(),
    rewardPerUser: numeric({ precision: 24, scale: 6 }).notNull(),
    maxWinners: integer().notNull(),
    // holding campaigns: the USD value of the token a joiner needs for this tier
    minHoldingUsd: numeric({ precision: 24, scale: 6 }),
    // segment campaigns: the segment rule tree of this tier (checked by the analytics' segment engine)
    rule: jsonb().$type<Record<string, unknown>>(),
  },
  (t) => [index().on(t.campaignId, t.position)],
);

export const campaignQuestions = core.table(
  'campaign_questions',
  {
    id: bigserial({ mode: 'number' }).primaryKey(),
    campaignId: bigint({ mode: 'number' }).notNull().references(() => campaigns.id, { onDelete: 'cascade' }),
    position: integer().notNull(),
    prompt: jsonb().$type<Localized>().notNull(),
    options: jsonb().$type<Localized[]>().notNull(),
    // never leaves the server: only the admin API may read it back out
    correctIndex: integer().notNull(),
  },
  (t) => [index().on(t.campaignId, t.position)],
);

/** The intro blocks of a campaign, in order. */
export const campaignContent = core.table(
  'campaign_content',
  {
    id: bigserial({ mode: 'number' }).primaryKey(),
    campaignId: bigint({ mode: 'number' }).notNull().references(() => campaigns.id, { onDelete: 'cascade' }),
    position: integer().notNull(),
    title: jsonb().$type<Localized>().notNull(),
    body: jsonb().$type<Localized>().notNull(),
    imageUrl: text(),
    videoUrl: text(),
  },
  (t) => [index().on(t.campaignId, t.position)],
);

/** Winner places per tier. Taking one is a single conditional UPDATE, so exactly `maxWinners` ever get one. */
export const tierSlots = core.table(
  'tier_slots',
  {
    tierId: bigint({ mode: 'number' }).primaryKey().references(() => campaignTiers.id, { onDelete: 'cascade' }),
    campaignId: bigint({ mode: 'number' }).notNull().references(() => campaigns.id, { onDelete: 'cascade' }),
    maxWinners: integer().notNull(),
    filled: integer().notNull().default(0),
    // places given back by a disqualification nobody could take yet; the next finisher gets the lowest one first
    vacant: integer().array().notNull().default(sql`'{}'::integer[]`),
  },
  (t) => [
    check('tier_slots_bounds', sql`${t.filled} >= 0 and ${t.filled} <= ${t.maxWinners}`),
    index().on(t.campaignId),
  ],
);

/** The frozen list: which wallet may join which tier. Wallets, because that is what the audience analysis scores. */
export const campaignEligibility = core.table(
  'campaign_eligibility',
  {
    campaignId: bigint({ mode: 'number' }).notNull().references(() => campaigns.id, { onDelete: 'cascade' }),
    address: text().notNull(), // Solana base58, exactly as given
    tierId: bigint({ mode: 'number' }).notNull().references(() => campaignTiers.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.campaignId, t.address] }), index().on(t.address)],
);

/**
 * Who may play. Accounts the panel named are written here while a draft (address null); at publish each listed
 * wallet adds the account that had proven it at that moment. One row per account and per wallet, so moving a
 * wallet to another account later lets nobody new in.
 */
export const campaignEligibleAccounts = core.table(
  'campaign_eligible_accounts',
  {
    campaignId: bigint({ mode: 'number' }).notNull().references(() => campaigns.id, { onDelete: 'cascade' }),
    userId: bigint({ mode: 'number' }).notNull(),
    tierId: bigint({ mode: 'number' }).notNull().references(() => campaignTiers.id, { onDelete: 'cascade' }),
    address: text(), // the listed wallet that put this account in; null when the account was named
  },
  (t) => [
    primaryKey({ columns: [t.campaignId, t.userId] }),
    unique('campaign_eligible_accounts_address').on(t.campaignId, t.address),
    index().on(t.userId),
  ],
);
