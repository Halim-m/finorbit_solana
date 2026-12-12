import { bigint, date, index, integer, numeric, primaryKey, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';
import { core } from '../../../shared/db/core.schema.js';

/** A person's read-only exchange key (sealed) and the activity summary imported with it. */
export const exchangeConnections = core.table(
  'exchange_connections',
  {
    userId: bigint({ mode: 'number' }).notNull(),
    exchange: text().notNull(),
    keyHint: text().notNull(),
    sealedKey: text().notNull(),
    sealedSecret: text().notNull(),
    sealedPassphrase: text(),
    // one key, one account: the same trading history must not count for several people (null until first synced)
    keyFingerprint: text(),
    status: text().notNull().default('connected'), // connected | error
    lastSyncAt: timestamp({ withTimezone: true }),
    tradeCount: integer(),
    volumeUsd365d: numeric({ precision: 20, scale: 0 }),
    assets: integer(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.exchange] }), index().on(t.exchange), uniqueIndex('exchange_connections_one_key').on(t.exchange, t.keyFingerprint)],
);

/** A connection's trading per UTC day, asset and side; replaced on every sync. The analysis reads it for time windows. */
export const exchangeTradeDays = core.table(
  'exchange_trade_days',
  {
    userId: bigint({ mode: 'number' }).notNull(),
    exchange: text().notNull(),
    day: date().notNull(),
    asset: text().notNull(),
    side: text().notNull(), // buy | sell
    trades: integer().notNull(),
    // dollar-quoted pairs only: a floor
    volumeUsd: numeric({ precision: 24, scale: 2 }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.exchange, t.day, t.asset, t.side] }), index().on(t.day)],
);
