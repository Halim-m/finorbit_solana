import type { Trade, WalletBalances, WalletPnl } from './market.js';

/**
 * What kind of wallet this is, from CoinGecko's wallet data alone: size, how it trades, what it holds and whether it
 * made money. Fixed rules, so the same data always gives the same profile. The console uses it to see whom a campaign
 * would reach.
 */
export type WalletSegment =
  | 'whale' | 'mid_size' | 'small'
  | 'bot_like' | 'active_trader' | 'occasional' | 'dormant'
  | 'stable_heavy' | 'long_tail' | 'concentrated'
  | 'in_profit' | 'in_loss';

export interface WalletActivity {
  /** Trades looked at (CoinGecko returns the latest 100 at most). */
  sampled: number;
  trades24h: number;
  trades7d: number;
  lastTradeAt: string | null;
  buys: number;
  sells: number;
  volumeUsd: number;
}

const STABLES = new Set(['EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB']);
const HOUR = 3_600_000;
const SAMPLE = 100;

export function walletActivity(trades: Trade[], now: Date): WalletActivity {
  const at = (t: Trade) => new Date(t.at).getTime();
  const since = (hours: number) => trades.filter((t) => now.getTime() - at(t) <= hours * HOUR).length;
  return {
    sampled: trades.length,
    trades24h: since(24),
    trades7d: since(24 * 7),
    lastTradeAt: trades.length ? trades.reduce((a, b) => (at(a) >= at(b) ? a : b)).at : null,
    buys: trades.filter((t) => t.kind === 'buy').length,
    sells: trades.filter((t) => t.kind === 'sell').length,
    volumeUsd: trades.reduce((s, t) => s + (t.volumeUsd ?? 0), 0),
  };
}

/** A full page of trades all inside a day: a hundred trades or more a day is a program, not a person. */
export function looksLikeBot(activity: WalletActivity): boolean {
  return activity.sampled >= SAMPLE && activity.trades24h >= SAMPLE;
}

export function walletSegments(input: { balances: WalletBalances | null; pnl: WalletPnl | null; activity: WalletActivity; now: Date }): WalletSegment[] {
  const { balances, pnl, activity, now } = input;
  const out: WalletSegment[] = [];
  const total = balances?.totalValueUsd ?? 0;
  out.push(total >= 100_000 ? 'whale' : total >= 1_000 ? 'mid_size' : 'small');

  if (looksLikeBot(activity)) out.push('bot_like');
  else if (activity.trades7d >= 10) out.push('active_trader');
  else if (activity.lastTradeAt && now.getTime() - new Date(activity.lastTradeAt).getTime() <= 30 * 24 * HOUR) out.push('occasional');
  else out.push('dormant');

  if (balances && total > 0) {
    const value = (h: WalletBalances['holdings'][number]) => h.valueUsd ?? 0;
    const stables = balances.holdings.filter((h) => STABLES.has(h.mint)).reduce((s, h) => s + value(h), 0);
    const longTail = balances.holdings
      .filter((h) => !h.native && !STABLES.has(h.mint) && (h.liquidityUsd ?? 0) < 1_000_000)
      .reduce((s, h) => s + value(h), 0);
    const biggest = Math.max(0, ...balances.holdings.map(value));
    if (stables / total >= 0.5) out.push('stable_heavy');
    if (longTail / total >= 0.5) out.push('long_tail');
    if (biggest / total >= 0.8 && balances.holdingsCount > 1) out.push('concentrated');
  }

  if (pnl) {
    const net = (pnl.realizedUsd ?? 0) + (pnl.unrealizedUsd ?? 0);
    if (net > 0) out.push('in_profit');
    else if (net < 0) out.push('in_loss');
  }
  return out;
}
