import { bigint, bigserial, boolean, index, integer, numeric, text, timestamp, unique } from 'drizzle-orm/pg-core';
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
    address: text().notNull(), // base58 Solana address, case-sensitive (older rows: lowercase EVM)
    status: text().notNull().default('won'), // won | void
    socialStatus: text().notNull().default('not_required'), // not_required | pending | verified | failed | unavailable
    // frozen by the admin's prepare: this entitlement is part of the payout (and the funding total)
    inPayout: boolean().notNull().default(false),
    claimedAt: timestamp({ withTimezone: true }),
    claimTx: text(), // the claim transaction's signature once it landed
    // the one claim transaction outstanding: its treasury signature, the whole treasury-signed tx (base64) and the
    // block height after which it can never land. A new one is issued only after that height and when it did not land.
    claimIssuedSig: text(),
    claimIssuedTx: text(),
    claimValidHeight: bigint({ mode: 'number' }),
    claimIssuedAt: timestamp({ withTimezone: true }),
    // the transaction signature the app reported after the wallet sent it (a hint; checked against the chain)
    claimReportedSig: text(),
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
  totalUnits: numeric({ precision: 78, scale: 0 }).notNull(),
  deadline: timestamp({ withTimezone: true }).notNull(),
  status: text().notNull().default('prepared'), // prepared | funded | legacy (a BSC distribution from before Solana)
  mint: text().notNull(),
  treasury: text().notNull(),
  fundedAt: timestamp({ withTimezone: true }),
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});
