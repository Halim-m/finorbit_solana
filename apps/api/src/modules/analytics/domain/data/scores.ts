/**
 * Behavioural scores of a person, each 0..1, ported from the original engine's `profile/scores.ts` where they apply
 * (holder, trader, recency, low-value activity) and new for the Solana edition (DeFi native, degen, airdrop farmer,
 * bot). Plain numbers: these are analytics, not money. Every score is rounded to 4 places.
 */

export const SIZE_BANDS = ['shrimp', 'fish', 'dolphin', 'whale'] as const;
export type SizeBand = (typeof SIZE_BANDS)[number];

const DAY_MS = 86_400_000;
const FLIPPER_DAYS = 7;
const HOLDER_DAYS = 180;
const RECENCY_FRESH_DAYS = 30;
const RECENCY_DEAD_DAYS = 365;
/** 10x annual turnover of the portfolio scores 1.0 */
const TRADER_TARGET_TURNOVER = 10;
/** a tiny (or unpriced) portfolio must not inflate turnover without bound */
const PORTFOLIO_FLOOR_USD = 100;
/** a trade worth less than this is dust */
export const DUST_TRADE_USD = 1;
export const MIN_PRICED_TRADES_FOR_DUST_RATIO = 10;
/** trades a day at which a wallet is surely a program */
export const BOT_TRADES_PER_DAY = 100;

export const round4 = (value: number): number => Math.round(value * 10_000) / 10_000;
const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

/** part / whole, 0..1 and rounded; 0 when there is no whole. */
export function share(part: number, whole: number): number {
  return whole > 0 ? round4(clamp01(part / whole)) : 0;
}

/** shrimp < $1k ≤ fish < $100k ≤ dolphin < $1M ≤ whale */
export function sizeBand(portfolioUsd: number): SizeBand {
  if (portfolioUsd >= 1_000_000) return 'whale';
  if (portfolioUsd >= 100_000) return 'dolphin';
  if (portfolioUsd >= 1_000) return 'fish';
  return 'shrimp';
}

/** Whole days from one instant to another, floored. */
export const wholeDays = (from: Date, to: Date): number => Math.floor((to.getTime() - from.getTime()) / DAY_MS);

/** 1 within 30 days of the last activity, falling linearly to 0 at a year; 0 with no activity at all. */
export function recencyScore(lastSeen: Date | null, now: Date): number {
  if (lastSeen === null) return 0;
  const days = wholeDays(lastSeen, now);
  if (days <= RECENCY_FRESH_DAYS) return 1;
  if (days >= RECENCY_DEAD_DAYS) return 0;
  return round4(1 - (days - RECENCY_FRESH_DAYS) / (RECENCY_DEAD_DAYS - RECENCY_FRESH_DAYS));
}

/** 365-day swap volume against the portfolio (floored at $100) on a log scale: 10x turnover a year is 1. */
export function traderScore(swapUsd365d: number, portfolioUsd: number): number {
  const turnover = swapUsd365d / Math.max(portfolioUsd, PORTFOLIO_FLOOR_USD);
  if (!(turnover > 0)) return 0;
  return round4(clamp01(Math.log10(1 + turnover) / Math.log10(1 + TRADER_TARGET_TURNOVER)));
}

export interface HeldPosition {
  /** when the position was first bought (or received); null = before the synced history */
  readonly firstIn: Date | null;
  readonly valueUsd: number;
}

/**
 * USD-weighted mean days the current holdings have been held, on the 7 → 180 day ramp. A position with no buy in the
 * synced history counts from `historyStart` (it was held at least that long). A $3 bag cannot outvote a $30k one.
 */
export function holderScore(positions: readonly HeldPosition[], now: Date, historyStart: Date): number {
  let weighted = 0;
  let weight = 0;
  for (const p of positions) {
    if (!(p.valueUsd > 0)) continue;
    const from = p.firstIn ?? historyStart;
    const days = Math.max(0, (now.getTime() - from.getTime()) / DAY_MS);
    weighted += p.valueUsd * days;
    weight += p.valueUsd;
  }
  if (weight <= 0) return 0;
  const mean = weighted / weight;
  return round4(clamp01((mean - FLIPPER_DAYS) / (HOLDER_DAYS - FLIPPER_DAYS)));
}

/** Trades under $1 among priced trades, once there are at least 10 priced trades to judge by. */
export function lowValueScore(pricedTrades: number, dustTrades: number): number {
  return pricedTrades >= MIN_PRICED_TRADES_FOR_DUST_RATIO ? share(dustTrades, pricedTrades) : 0;
}

/** A hundred trades in a day is a program: min(1, busiest day / 100). */
export function botScore(maxTradesPerDay: number): number {
  return round4(clamp01(maxTradesPerDay / BOT_TRADES_PER_DAY));
}

export const SCORE_INFO = [
  { key: 'score_holder', label: 'Holder', desc: 'How long the current holdings have been held, weighted by value (7 days = 0, 180 days or more = 1).' },
  { key: 'score_trader', label: 'Trader', desc: 'Swap volume of the last 365 days against the portfolio, on a log scale (10x turnover a year = 1).' },
  { key: 'score_recency', label: 'Recency', desc: '1 when active in the last 30 days, falling to 0 at a year without activity.' },
  { key: 'score_defi_native', label: 'DeFi native', desc: 'Share of traded volume in DeFi and liquid staking tokens (SOL and stablecoin legs left out).' },
  { key: 'score_degen', label: 'Degen', desc: 'Share of traded volume in meme coins and long-tail tokens (under $1M liquidity).' },
  { key: 'score_airdrop_farmer', label: 'Airdrop farmer', desc: 'Share of the tokens received by transfer that are spam.' },
  { key: 'score_low_value_activity', label: 'Low-value activity', desc: 'Share of priced trades under $1 (needs 10 priced trades).' },
  { key: 'score_bot', label: 'Bot', desc: 'Busiest day of trading against 100 trades a day.' },
] as const;
