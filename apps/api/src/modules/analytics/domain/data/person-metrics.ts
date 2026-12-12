import { NATIVE_SOL, SOL_MINT } from '../categories.js';
import { isQuoteMint, isSolMint, isStableMint } from './category-map.js';
import {
  DUST_TRADE_USD, botScore, holderScore, lowValueScore, recencyScore, round4, share, sizeBand, traderScore, wholeDays, type SizeBand,
} from './scores.js';
import { HISTORY_DAYS } from './sync-plan.js';

/**
 * One person's daily facts and metrics, from their stored trades, transfers, latest holdings and PnL (docs/analytics.md,
 * "Metrics"). Pure: the metrics job loads the rows, this computes, the job writes. The segment compiler reads the
 * same daily facts for its windows, so the rules here and there must agree:
 *
 * - a trade buys its `to` token and sells its `from` token, and its USD volume counts on both legs;
 * - a token's inflow / outflow is everything that came in / went out of it that day: swaps and transfers together
 *   (bought_usd + transfers in / sold_usd + transfers out); the transfer counts are transfers only;
 * - a transfer in the same transaction as one of the person's trades is a swap leg (or its fee) and is left out;
 * - a spam token's transfer is worth nothing (its daily rows are kept: the compiler leaves spam tokens out itself);
 *   unpriced trades and transfers count, at $0, and lower the coverage;
 * - holdings are each wallet's latest close; spam and unpriced holdings count nothing; a holding under $1 is not "held";
 * - SOL (native or wrapped) and the big stablecoins are the cash side: left out of category shares and long tail.
 */

/** holdings in tokens with this much liquidity count as buying power */
export const LIQUID_USD = 100_000;
/** under this much liquidity a token is long tail */
export const LONG_TAIL_USD = 1_000_000;
/** a holding worth less is dust, not "held" */
export const HELD_MIN_USD = 1;
export const UNCATEGORIZED = 'uncategorized';

const DAY_MS = 86_400_000;

export interface TokenFacts {
  category: string | null;
  isSpam: boolean;
  isStable: boolean;
  liquidityUsd: number | null;
}
export interface TradeFact {
  at: Date;
  fromMint: string;
  toMint: string;
  volumeUsd: number | null;
  protocol: string;
  txHash: string;
}
export interface TransferFact {
  at: Date;
  direction: 'in' | 'out';
  mint: string;
  valueUsd: number | null;
  txHash: string;
}
export interface HoldingFact {
  mint: string;
  valueUsd: number | null;
  liquidityUsd: number | null;
}
export interface PnlFact {
  mint: string;
  realizedUsd: number | null;
  unrealizedUsd: number | null;
  buys: number;
  sells: number;
}

export interface PersonInput {
  now: Date;
  walletCount: number;
  /** the earliest first trade or transfer recorded on the person's wallets */
  firstSeenAt: Date | null;
  trades: readonly TradeFact[];
  transfers: readonly TransferFact[];
  /** the latest close of each wallet */
  holdings: readonly HoldingFact[];
  pnl: readonly PnlFact[];
  token: (mint: string) => TokenFacts | undefined;
}

export interface TokenDay {
  day: string;
  mint: string;
  buyCount: number;
  sellCount: number;
  boughtUsd: number;
  soldUsd: number;
  transferInCount: number;
  transferOutCount: number;
  inflowUsd: number;
  outflowUsd: number;
}

export interface ActivityDay {
  day: string;
  txType: 'swap' | 'transfer';
  protocol: string;
  txCount: number;
  pricedCount: number;
  volumeUsd: number;
}

/** The scalar metrics, named as the columns of analytics_person_metrics. */
export interface PersonMetrics {
  portfolioUsd: number;
  buyingPowerUsd: number;
  dryPowderUsd: number;
  sizeBand: SizeBand;
  holdingsStablecoinUsd: number;
  holdingsStakingUsd: number;
  holdingsLongtailUsd: number;
  holdingsIdleUsd: number;
  distinctTokensHeld: number;
  totalVolumeUsd: number;
  volumeUsd365d: number;
  txCount: number;
  activeMonths: number;
  walletAgeDays: number | null;
  inactiveDays: number | null;
  firstSeen: string | null;
  lastSeen: string | null;
  maxTradesPerDay: number;
  realizedPnlUsd: number;
  unrealizedPnlUsd: number;
  netPnlUsd: number;
  tokensTraded: number;
  winRatePct: number | null;
  walletCount: number;
  topCategory: string | null;
  topProtocol: string | null;
  usdCoveragePct: number | null;
  scoreHolder: number;
  scoreTrader: number;
  scoreRecency: number;
  scoreDefiNative: number;
  scoreDegen: number;
  scoreAirdropFarmer: number;
  scoreLowValueActivity: number;
  scoreBot: number;
}

/** Stored as analytics_person_metrics.profile: what the people screens and the app's profile summary read. */
export interface PersonProfile {
  version: 1;
  /** traded USD (both legs) per token category, SOL and stablecoin legs left out */
  categoryTraded: Record<string, number>;
  /** USD held per token category at the latest close, spam left out */
  categoryHeld: Record<string, number>;
  /** swaps and their USD volume per DEX */
  protocols: Record<string, { txs: number; usd: number }>;
  /** the last 12 UTC months with any activity, oldest first: transactions and traded USD per category */
  months: { month: string; txCount: number; traded: Record<string, number> }[];
}

export interface PersonFacts {
  tokenDays: TokenDay[];
  activityDays: ActivityDay[];
  metrics: PersonMetrics;
  profile: PersonProfile;
}

export const dayOf = (at: Date): string => at.toISOString().slice(0, 10);
const usd2 = (n: number): number => Math.round(n * 100) / 100;
const add = (map: Map<string, number> | Record<string, number>, key: string, value: number) => {
  if (map instanceof Map) map.set(key, (map.get(key) ?? 0) + value);
  else map[key] = (map[key] ?? 0) + value;
};
const argmax = (entries: Iterable<[string, number]>, skip: string | null = null): string | null => {
  let best: [string, number] | null = null;
  for (const e of entries) if (e[0] !== skip && e[1] > 0 && (!best || e[1] > best[1] || (e[1] === best[1] && e[0] < best[0]))) best = e;
  return best?.[0] ?? null;
};
/** Native SOL and wrapped SOL are one asset when asking "when was it first bought". */
const asset = (mint: string) => (mint === NATIVE_SOL ? SOL_MINT : mint);

/** The last `count` UTC months, oldest first, this one included. */
export function lastMonths(now: Date, count = 12): string[] {
  return Array.from({ length: count }, (_, i) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (count - 1 - i), 1)).toISOString().slice(0, 7));
}

export function buildPersonFacts(input: PersonInput): PersonFacts {
  const { now, token } = input;
  const tradeTxs = new Set(input.trades.map((t) => t.txHash));
  const transfers = input.transfers.filter((t) => !tradeTxs.has(t.txHash));
  const isCash = (mint: string) => isQuoteMint(mint) || token(mint)?.isStable === true;

  // ---- daily facts ----
  const tokenDays = new Map<string, TokenDay>();
  const activity = new Map<string, ActivityDay>();
  const tokenDay = (day: string, mint: string) => {
    const key = `${day}|${mint}`;
    let row = tokenDays.get(key);
    if (!row) {
      row = { day, mint, buyCount: 0, sellCount: 0, boughtUsd: 0, soldUsd: 0, transferInCount: 0, transferOutCount: 0, inflowUsd: 0, outflowUsd: 0 };
      tokenDays.set(key, row);
    }
    return row;
  };
  const activityDay = (day: string, txType: 'swap' | 'transfer', protocol: string) => {
    const key = `${day}|${txType}|${protocol}`;
    let row = activity.get(key);
    if (!row) {
      row = { day, txType, protocol, txCount: 0, pricedCount: 0, volumeUsd: 0 };
      activity.set(key, row);
    }
    return row;
  };
  const firstIn = new Map<string, number>();
  const firstInAt = (mint: string, at: Date) => {
    const key = asset(mint);
    firstIn.set(key, Math.min(firstIn.get(key) ?? Infinity, at.getTime()));
  };

  let pricedSwaps = 0;
  let dustSwaps = 0;
  for (const t of input.trades) {
    const day = dayOf(t.at);
    const volume = t.volumeUsd ?? 0;
    const bought = tokenDay(day, t.toMint);
    bought.buyCount += 1;
    bought.boughtUsd += volume;
    bought.inflowUsd += volume;
    const sold = tokenDay(day, t.fromMint);
    sold.sellCount += 1;
    sold.soldUsd += volume;
    sold.outflowUsd += volume;
    const a = activityDay(day, 'swap', t.protocol);
    a.txCount += 1;
    a.volumeUsd += volume;
    if (t.volumeUsd !== null) {
      a.pricedCount += 1;
      pricedSwaps += 1;
      if (t.volumeUsd < DUST_TRADE_USD) dustSwaps += 1;
    }
    firstInAt(t.toMint, t.at);
  }

  const received = new Set<string>();
  for (const f of transfers) {
    const day = dayOf(f.at);
    const spam = token(f.mint)?.isSpam === true;
    const value = spam ? 0 : (f.valueUsd ?? 0);
    const priced = !spam && f.valueUsd !== null;
    const d = tokenDay(day, f.mint);
    if (f.direction === 'in') {
      d.transferInCount += 1;
      d.inflowUsd += value;
      firstInAt(f.mint, f.at);
      if (!isSolMint(f.mint)) received.add(f.mint);
    } else {
      d.transferOutCount += 1;
      d.outflowUsd += value;
    }
    const a = activityDay(day, 'transfer', '');
    a.txCount += 1;
    a.volumeUsd += value;
    if (priced) a.pricedCount += 1;
  }

  // ---- activity ----
  const acts = [...activity.values()];
  const days = [...new Set(acts.map((a) => a.day))].sort();
  const firstDay = days[0] ?? null;
  const lastDay = days.at(-1) ?? null;
  const cutoff = dayOf(new Date(now.getTime() - 364 * DAY_MS));
  const swapsPerDay = new Map<string, number>();
  const protocols: PersonProfile['protocols'] = {};
  let txCount = 0;
  let totalVolume = 0;
  let volume365 = 0;
  let swapVolume365 = 0;
  let swaps = 0;
  for (const a of acts) {
    txCount += a.txCount;
    totalVolume += a.volumeUsd;
    if (a.day >= cutoff) volume365 += a.volumeUsd;
    if (a.txType !== 'swap') continue;
    swaps += a.txCount;
    if (a.day >= cutoff) swapVolume365 += a.volumeUsd;
    add(swapsPerDay, a.day, a.txCount);
    if (a.protocol) {
      const p = (protocols[a.protocol] ??= { txs: 0, usd: 0 });
      p.txs += a.txCount;
      p.usd += a.volumeUsd;
    }
  }
  const maxTradesPerDay = Math.max(0, ...swapsPerDay.values());
  const lastSeenAt = lastDay ? new Date(`${lastDay}T00:00:00Z`) : null;
  const firstActivity = firstDay ? new Date(`${firstDay}T00:00:00Z`).getTime() : Infinity;
  const earliest = Math.min(firstActivity, input.firstSeenAt?.getTime() ?? Infinity);

  // ---- holdings (latest close) ----
  let portfolio = 0;
  let dryPowder = 0;
  let buyingPower = 0;
  let stablecoins = 0;
  let staking = 0;
  let longTail = 0;
  let idle = 0;
  const held = new Set<string>();
  const categoryHeld: Record<string, number> = {};
  const positions: { firstIn: Date | null; valueUsd: number }[] = [];
  for (const h of input.holdings) {
    const info = token(h.mint);
    if (info?.isSpam || h.valueUsd === null || !(h.valueUsd > 0)) continue;
    const value = h.valueUsd;
    const liquidity = info?.liquidityUsd ?? h.liquidityUsd;
    const category = info?.category ?? (isSolMint(h.mint) ? 'l1' : isStableMint(h.mint) ? 'stablecoin' : null);
    const stable = isStableMint(h.mint) || info?.isStable === true || category === 'stablecoin';
    portfolio += value;
    if (isSolMint(h.mint) || stable) {
      dryPowder += value;
      buyingPower += value;
    } else if ((liquidity ?? 0) >= LIQUID_USD) buyingPower += value;
    if (stable) stablecoins += value;
    else if (category === 'lst') staking += value;
    else if (!isSolMint(h.mint) && (liquidity ?? 0) < LONG_TAIL_USD) longTail += value;
    else idle += value;
    if (value >= HELD_MIN_USD) held.add(h.mint);
    add(categoryHeld, category ?? UNCATEGORIZED, value);
    const first = firstIn.get(asset(h.mint));
    positions.push({ firstIn: first === undefined ? null : new Date(first), valueUsd: value });
  }

  // ---- what they trade (SOL and stablecoin legs left out) ----
  const categoryTraded: Record<string, number> = {};
  const monthTraded = new Map<string, Record<string, number>>();
  let traded = 0;
  let defi = 0;
  let degen = 0;
  for (const d of tokenDays.values()) {
    const usd = d.boughtUsd + d.soldUsd;
    if (usd <= 0 || isCash(d.mint)) continue;
    const info = token(d.mint);
    const category = info?.category ?? UNCATEGORIZED;
    traded += usd;
    add(categoryTraded, category, usd);
    if (category === 'defi' || category === 'lst') defi += usd;
    if (category === 'meme' || (info?.liquidityUsd ?? 0) < LONG_TAIL_USD) degen += usd;
    const month = d.day.slice(0, 7);
    add(monthTraded.get(month) ?? monthTraded.set(month, {}).get(month)!, category, usd);
  }

  // ---- PnL ----
  let realized = 0;
  let unrealized = 0;
  let tokensTraded = 0;
  let closed = 0;
  let wins = 0;
  for (const p of input.pnl) {
    realized += p.realizedUsd ?? 0;
    if (!token(p.mint)?.isSpam) unrealized += p.unrealizedUsd ?? 0;
    if (p.buys + p.sells > 0) tokensTraded += 1;
    if (p.realizedUsd !== null && p.realizedUsd !== 0) {
      closed += 1;
      if (p.realizedUsd > 0) wins += 1;
    }
  }

  const spamReceived = [...received].filter((m) => token(m)?.isSpam === true).length;
  const metrics: PersonMetrics = {
    portfolioUsd: usd2(portfolio),
    buyingPowerUsd: usd2(buyingPower),
    dryPowderUsd: usd2(dryPowder),
    sizeBand: sizeBand(portfolio),
    holdingsStablecoinUsd: usd2(stablecoins),
    holdingsStakingUsd: usd2(staking),
    holdingsLongtailUsd: usd2(longTail),
    holdingsIdleUsd: usd2(idle),
    distinctTokensHeld: held.size,
    totalVolumeUsd: usd2(totalVolume),
    volumeUsd365d: usd2(volume365),
    txCount,
    activeMonths: new Set(days.map((d) => d.slice(0, 7))).size,
    walletAgeDays: Number.isFinite(earliest) ? Math.max(0, wholeDays(new Date(earliest), now)) : null,
    inactiveDays: lastSeenAt ? Math.max(0, wholeDays(lastSeenAt, now)) : null,
    firstSeen: firstDay,
    lastSeen: lastDay,
    maxTradesPerDay,
    realizedPnlUsd: usd2(realized),
    unrealizedPnlUsd: usd2(unrealized),
    netPnlUsd: usd2(realized + unrealized),
    tokensTraded,
    winRatePct: closed ? round4(wins / closed) : null,
    walletCount: input.walletCount,
    topCategory: argmax(Object.entries(categoryTraded), UNCATEGORIZED) ?? argmax(Object.entries(categoryHeld), UNCATEGORIZED),
    topProtocol: argmax(Object.entries(protocols).map(([k, v]) => [k, v.usd] as [string, number]))
      ?? argmax(Object.entries(protocols).map(([k, v]) => [k, v.txs] as [string, number])),
    usdCoveragePct: swaps ? round4(pricedSwaps / swaps) : null,
    scoreHolder: holderScore(positions, now, new Date(now.getTime() - HISTORY_DAYS * DAY_MS)),
    scoreTrader: traderScore(swapVolume365, portfolio),
    scoreRecency: recencyScore(lastSeenAt, now),
    scoreDefiNative: share(defi, traded),
    scoreDegen: share(degen, traded),
    scoreAirdropFarmer: share(spamReceived, received.size),
    scoreLowValueActivity: lowValueScore(pricedSwaps, dustSwaps),
    scoreBot: botScore(maxTradesPerDay),
  };

  const months = new Map<string, number>();
  for (const a of acts) add(months, a.day.slice(0, 7), a.txCount);
  const round = (r: Record<string, number>) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, usd2(v)]).sort((a, b) => Number(b[1]) - Number(a[1])));
  const profile: PersonProfile = {
    version: 1,
    categoryTraded: round(categoryTraded),
    categoryHeld: round(categoryHeld),
    protocols: Object.fromEntries(Object.entries(protocols).map(([k, v]) => [k, { txs: v.txs, usd: usd2(v.usd) }])),
    months: lastMonths(now)
      .filter((m) => months.has(m))
      .map((month) => ({ month, txCount: months.get(month)!, traded: round(monthTraded.get(month) ?? {}) })),
  };

  return { tokenDays: [...tokenDays.values()], activityDays: acts, metrics, profile };
}
