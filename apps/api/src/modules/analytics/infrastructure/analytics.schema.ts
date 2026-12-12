import { bigint, bigserial, boolean, date, index, integer, jsonb, numeric, primaryKey, text, timestamp } from 'drizzle-orm/pg-core';
import { core } from '../../../shared/db/core.schema.js';

/**
 * The analytics data of the Solana edition, all from CoinGecko's API and the Solana network.
 *
 * A *person* is who a segment counts: an app account (kind 'app', its proven Solana wallets, mirrored from the
 * wallets module), or a tracked wallet found through CoinGecko (kind 'tracked': active traders of trending pools, top
 * holders or top traders of a token). Segment counts and the people screens see everyone; campaign tiers and the
 * frozen list only ever take app accounts.
 *
 * user ids are plain numbers: this module never reads another module's tables, it asks their services.
 */
export const analyticsPeople = core.table(
  'analytics_people',
  {
    id: bigserial({ mode: 'number' }).primaryKey(),
    kind: text().notNull(), // app | tracked
    userId: bigint({ mode: 'number' }).unique(), // set for kind 'app'
    label: text(), // tracked: e.g. "JUP top holder"
    source: text().notNull(), // app | active_trader | top_holder | top_trader | manual
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index().on(t.kind)],
);

export const analyticsWallets = core.table(
  'analytics_wallets',
  {
    address: text().primaryKey(), // base58, case kept
    personId: bigint({ mode: 'number' }).notNull().references(() => analyticsPeople.id, { onDelete: 'cascade' }),
    addedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    syncStatus: text().notNull().default('pending'), // pending | ok | error | skipped_bot
    syncError: text(),
    lastSyncedAt: timestamp({ withTimezone: true }),
    // trades and transfers are complete up to here (the next sync asks from it on)
    syncedUntil: timestamp({ withTimezone: true }),
    // the first trade or transfer seen (within the synced history)
    firstSeenAt: timestamp({ withTimezone: true }),
  },
  (t) => [index().on(t.personId), index().on(t.syncStatus)],
);

/** Token reference: CoinGecko onchain token data and its category (CoinGecko categories mapped to our keys). */
export const analyticsTokens = core.table('analytics_tokens', {
  mint: text().primaryKey(),
  symbol: text().notNull().default(''),
  name: text().notNull().default(''),
  coinId: text(),
  decimals: integer(),
  category: text(), // primary category key (ai, meme, defi, stablecoin, lst, ...), null = uncategorised
  categories: jsonb().$type<string[]>().notNull().default([]), // raw CoinGecko / GeckoTerminal category names
  categorySource: text().notNull().default('coingecko'), // coingecko | manual
  isStable: boolean().notNull().default(false),
  isSpam: boolean().notNull().default(false), // no price, no pool, or a dust airdrop: never counted as value
  spamSource: text().notNull().default('rule'), // rule | manual
  priceUsd: numeric({ precision: 38, scale: 18 }),
  liquidityUsd: numeric({ precision: 24, scale: 2 }),
  marketCapUsd: numeric({ precision: 24, scale: 2 }),
  gtScore: numeric({ precision: 6, scale: 2 }),
  updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

/** DEX trades of a wallet (CoinGecko wallet trades). A trade sells `fromMint` and buys `toMint`. */
export const analyticsTrades = core.table(
  'analytics_trades',
  {
    id: text().primaryKey(), // CoinGecko's trade id
    wallet: text().notNull(),
    personId: bigint({ mode: 'number' }).notNull(),
    at: timestamp({ withTimezone: true }).notNull(),
    day: date().notNull(),
    kind: text().notNull(), // buy | sell (CoinGecko's side)
    fromMint: text().notNull(),
    toMint: text().notNull(),
    fromAmount: numeric({ precision: 38, scale: 18 }).notNull(),
    toAmount: numeric({ precision: 38, scale: 18 }).notNull(),
    volumeUsd: numeric({ precision: 24, scale: 6 }),
    protocol: text().notNull().default(''), // the pool's DEX (raydium, orca, meteora, pumpswap, ...)
    pool: text(),
    txHash: text().notNull(),
  },
  (t) => [index().on(t.personId, t.day), index().on(t.wallet, t.at)],
);

/** Token transfers in and out of a wallet (CoinGecko wallet transfers). */
export const analyticsTransfers = core.table(
  'analytics_transfers',
  {
    id: text().primaryKey(),
    wallet: text().notNull(),
    personId: bigint({ mode: 'number' }).notNull(),
    at: timestamp({ withTimezone: true }).notNull(),
    day: date().notNull(),
    direction: text().notNull(), // in | out
    mint: text().notNull(),
    amount: numeric({ precision: 38, scale: 18 }).notNull(),
    valueUsd: numeric({ precision: 24, scale: 6 }),
    counterparty: text(),
    txHash: text().notNull(),
  },
  (t) => [index().on(t.personId, t.day), index().on(t.wallet, t.at)],
);

/** Holdings at each daily close (CoinGecko wallet balances). The newest day is "now"; older days answer ASOF. */
export const analyticsHoldings = core.table(
  'analytics_holdings',
  {
    day: date().notNull(),
    wallet: text().notNull(),
    personId: bigint({ mode: 'number' }).notNull(),
    mint: text().notNull(),
    amount: numeric({ precision: 38, scale: 18 }).notNull(),
    priceUsd: numeric({ precision: 38, scale: 18 }),
    valueUsd: numeric({ precision: 24, scale: 6 }),
    liquidityUsd: numeric({ precision: 24, scale: 2 }),
  },
  (t) => [primaryKey({ columns: [t.day, t.wallet, t.mint] }), index().on(t.personId, t.day)],
);

/** Trading results per wallet and token (CoinGecko wallet PnL). */
export const analyticsTokenPnl = core.table(
  'analytics_token_pnl',
  {
    wallet: text().notNull(),
    mint: text().notNull(),
    personId: bigint({ mode: 'number' }).notNull(),
    realizedUsd: numeric({ precision: 24, scale: 6 }),
    unrealizedUsd: numeric({ precision: 24, scale: 6 }),
    buys: integer().notNull().default(0),
    sells: integer().notNull().default(0),
    boughtUsd: numeric({ precision: 24, scale: 6 }),
    soldUsd: numeric({ precision: 24, scale: 6 }),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.wallet, t.mint] }), index().on(t.personId)],
);

/** Daily facts per person and token: the base of every windowed category and token metric. */
export const analyticsTokenDays = core.table(
  'analytics_token_days',
  {
    personId: bigint({ mode: 'number' }).notNull(),
    day: date().notNull(),
    mint: text().notNull(),
    buyCount: integer().notNull().default(0),
    sellCount: integer().notNull().default(0),
    boughtUsd: numeric({ precision: 24, scale: 6 }).notNull().default('0'),
    soldUsd: numeric({ precision: 24, scale: 6 }).notNull().default('0'),
    transferInCount: integer().notNull().default(0),
    transferOutCount: integer().notNull().default(0),
    inflowUsd: numeric({ precision: 24, scale: 6 }).notNull().default('0'),
    outflowUsd: numeric({ precision: 24, scale: 6 }).notNull().default('0'),
  },
  (t) => [primaryKey({ columns: [t.personId, t.day, t.mint] }), index().on(t.day)],
);

/** Daily facts per person, transaction type (swap | transfer) and protocol ('' when none). */
export const analyticsActivityDays = core.table(
  'analytics_activity_days',
  {
    personId: bigint({ mode: 'number' }).notNull(),
    day: date().notNull(),
    txType: text().notNull(),
    protocol: text().notNull().default(''),
    txCount: integer().notNull().default(0),
    pricedCount: integer().notNull().default(0),
    volumeUsd: numeric({ precision: 24, scale: 6 }).notNull().default('0'),
  },
  (t) => [primaryKey({ columns: [t.personId, t.day, t.txType, t.protocol] }), index().on(t.day)],
);

/**
 * Every scalar metric of the catalog, one row per person, rebuilt by the `metrics` job. Columns are named exactly as
 * the catalog keys (snake case), so the segment compiler maps a metric to a column with no table of its own.
 */
export const analyticsPersonMetrics = core.table('analytics_person_metrics', {
  personId: bigint({ mode: 'number' }).primaryKey(),
  computedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  // portfolio (latest close)
  portfolioUsd: numeric({ precision: 24, scale: 2 }).notNull().default('0'),
  buyingPowerUsd: numeric({ precision: 24, scale: 2 }).notNull().default('0'),
  dryPowderUsd: numeric({ precision: 24, scale: 2 }).notNull().default('0'),
  sizeBand: text().notNull().default('shrimp'), // shrimp | fish | dolphin | whale
  holdingsStablecoinUsd: numeric({ precision: 24, scale: 2 }).notNull().default('0'),
  holdingsStakingUsd: numeric({ precision: 24, scale: 2 }).notNull().default('0'),
  holdingsLongtailUsd: numeric({ precision: 24, scale: 2 }).notNull().default('0'),
  holdingsIdleUsd: numeric({ precision: 24, scale: 2 }).notNull().default('0'),
  distinctTokensHeld: integer().notNull().default(0),
  // volume / activity
  totalVolumeUsd: numeric({ precision: 24, scale: 2 }).notNull().default('0'),
  volumeUsd365d: numeric({ precision: 24, scale: 2 }).notNull().default('0'),
  txCount: integer().notNull().default(0),
  activeMonths: integer().notNull().default(0),
  walletAgeDays: integer(),
  inactiveDays: integer(),
  firstSeen: date(),
  lastSeen: date(),
  maxTradesPerDay: integer().notNull().default(0),
  // trading results (CoinGecko PnL)
  realizedPnlUsd: numeric({ precision: 24, scale: 2 }).notNull().default('0'),
  unrealizedPnlUsd: numeric({ precision: 24, scale: 2 }).notNull().default('0'),
  netPnlUsd: numeric({ precision: 24, scale: 2 }).notNull().default('0'),
  tokensTraded: integer().notNull().default(0),
  winRatePct: numeric({ precision: 6, scale: 4 }), // 0..1, null with no closed trades
  // identity
  walletCount: integer().notNull().default(0),
  topCategory: text(),
  topProtocol: text(),
  usdCoveragePct: numeric({ precision: 6, scale: 4 }), // 0..1
  // scores, 0..1
  scoreHolder: numeric({ precision: 6, scale: 4 }).notNull().default('0'),
  scoreTrader: numeric({ precision: 6, scale: 4 }).notNull().default('0'),
  scoreRecency: numeric({ precision: 6, scale: 4 }).notNull().default('0'),
  scoreDefiNative: numeric({ precision: 6, scale: 4 }).notNull().default('0'),
  scoreDegen: numeric({ precision: 6, scale: 4 }).notNull().default('0'),
  scoreAirdropFarmer: numeric({ precision: 6, scale: 4 }).notNull().default('0'),
  scoreLowValueActivity: numeric({ precision: 6, scale: 4 }).notNull().default('0'),
  scoreBot: numeric({ precision: 6, scale: 4 }).notNull().default('0'),
  // the merged profile the people detail and the app's profile summary read
  profile: jsonb().$type<Record<string, unknown>>().notNull().default({}),
});

/** Saved segments: a named rule. */
export const analyticsSegments = core.table('analytics_segments', {
  id: bigserial({ mode: 'number' }).primaryKey(),
  name: text().notNull(),
  rule: jsonb().$type<Record<string, unknown>>().notNull(),
  peopleCount: integer(),
  appUserCount: integer(),
  updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

/** Job runs: the console, the nightly schedule and the command line share them; one job runs at a time. */
export const analyticsJobRuns = core.table(
  'analytics_job_runs',
  {
    id: bigserial({ mode: 'number' }).primaryKey(),
    key: text().notNull(),
    trigger: text().notNull(), // schedule | manual
    status: text().notNull(), // running | ok | error
    startedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp({ withTimezone: true }),
    stats: jsonb().$type<Record<string, unknown>>().notNull().default({}),
    log: text().notNull().default(''),
  },
  (t) => [index().on(t.key, t.startedAt)],
);
