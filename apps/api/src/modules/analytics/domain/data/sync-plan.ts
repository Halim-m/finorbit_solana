import { NATIVE_SOL } from '../categories.js';
import { BOT_TRADES_PER_DAY } from './scores.js';

/**
 * How a wallet's history is read from CoinGecko: back a year on the first sync, from where the last one ended after
 * that, in windows of at most 30 days (CoinGecko's limit), newest first, so a capped wallet keeps its latest history.
 */
export const HISTORY_DAYS = 365;
export const WINDOW_DAYS = 30;
/** trades / transfers read per wallet and sync at most */
export const MAX_TRADES = 3_000;
export const MAX_TRANSFERS = 3_000;
/** the next sync starts a little before the last one ended: trades indexed late are not lost (ids dedupe) */
export const OVERLAP_MS = 60 * 60_000;
/** native SOL moves smaller than this are fees, tips, rent and address poisoning, not transfers */
export const DUST_SOL = 0.001;

const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;

export interface Window {
  from: Date;
  to: Date;
}

/** The end of every window: a minute ago, on the minute (CoinGecko refuses a `to` in the future). */
export function windowEnd(now: Date): Date {
  return new Date(Math.floor((now.getTime() - MINUTE_MS) / MINUTE_MS) * MINUTE_MS);
}

/** Where a wallet's sync starts: a year back the first time, else a little before where the last one ended. */
export function syncStart(syncedUntil: Date | null, now: Date): Date {
  const floor = now.getTime() - HISTORY_DAYS * DAY_MS;
  return new Date(syncedUntil ? Math.max(floor, syncedUntil.getTime() - OVERLAP_MS) : floor);
}

/** [from, end] in windows of at most 30 days, newest first. */
export function syncWindows(from: Date, end: Date): Window[] {
  const out: Window[] = [];
  let to = end.getTime();
  const start = Math.floor(from.getTime() / MINUTE_MS) * MINUTE_MS;
  while (to > start) {
    const begin = Math.max(start, to - WINDOW_DAYS * DAY_MS);
    out.push({ from: new Date(begin), to: new Date(to) });
    to = begin;
  }
  return out;
}

/** The busiest UTC day of these timestamps (ISO strings). */
export function maxPerDay(timestamps: readonly string[]): number {
  const days = new Map<string, number>();
  for (const at of timestamps) days.set(at.slice(0, 10), (days.get(at.slice(0, 10)) ?? 0) + 1);
  return Math.max(0, ...days.values());
}

/** A wallet whose first page of trades has a day with 100 trades or more is a program: it is not synced. */
export function looksLikeBotPage(timestamps: readonly string[]): boolean {
  return maxPerDay(timestamps) >= BOT_TRADES_PER_DAY;
}

/** Dust dropped before it is stored: zero-amount transfers (address poisoning) and native SOL fees, tips and poisoning. */
export function isDustTransfer(transfer: { mint: string; amount: string }): boolean {
  const amount = Number(transfer.amount);
  return !(amount > 0) || (transfer.mint === NATIVE_SOL && amount < DUST_SOL);
}
