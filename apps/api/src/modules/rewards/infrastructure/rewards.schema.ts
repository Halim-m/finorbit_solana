import { bigint, bigserial, index, integer, jsonb, numeric, text, timestamp, unique } from 'drizzle-orm/pg-core';
import { core } from '../../../shared/db/core.schema.js';

/** What a winner is owed. Written in the same transaction as the win; the address is frozen at that moment. */
export const entitlements = core.table(
  'entitlements',
  {
    id: bigserial({ mode: 'number' }).primaryKey(),
    campaignId: bigint({ mode: 'number' }).notNull(),
    userId: bigint({ mode: 'number' }).notNull(),
    tierId: bigint({ mode: 'number' }).notNull(),
    slotNo: integer().notNull(),
    amountUnits: numeric({ precision: 78, scale: 0 }).notNull(),
    address: text().notNull(), // lowercase
    status: text().notNull().default('won'), // won | void
    socialStatus: text().notNull().default('not_required'), // not_required | pending | verified | failed | unavailable
    proof: jsonb().$type<string[]>(),
    claimedAt: timestamp({ withTimezone: true }),
    claimTx: text(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('entitlements_campaign_user').on(t.campaignId, t.userId),
    index().on(t.userId),
    index().on(t.campaignId, t.status),
    index().on(t.address),
  ],
);

export const distributions = core.table('distributions', {
  campaignId: bigint({ mode: 'number' }).primaryKey(),
  chainId: integer().notNull(),
  contract: text(),
  token: text().notNull(),
  root: text().notNull(),
  totalUnits: numeric({ precision: 78, scale: 0 }).notNull(),
  deadline: timestamp({ withTimezone: true }).notNull(),
  status: text().notNull().default('prepared'), // prepared | funded
  fundedTx: text(),
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});
