import { describe, expect, it } from 'vitest';
import { NATIVE_SOL, SOL_MINT } from '../categories.js';
import { buildPersonFacts, type PersonInput, type TokenFacts } from './person-metrics.js';

const NOW = new Date('2026-12-12T12:00:00Z');
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const MEME = 'MemeMint1111111111111111111111111111111111';
const JUP = 'JupMint11111111111111111111111111111111111';
const MSOL = 'MsolMint1111111111111111111111111111111111';
const SPAM = 'SpamMint1111111111111111111111111111111111';
const DUST = 'DustMint1111111111111111111111111111111111';

const TOKENS = new Map<string, TokenFacts>([
  [SOL_MINT, { category: 'l1', isSpam: false, isStable: false, liquidityUsd: 1e10 }],
  [NATIVE_SOL, { category: 'l1', isSpam: false, isStable: false, liquidityUsd: 1e10 }],
  [USDC, { category: 'stablecoin', isSpam: false, isStable: true, liquidityUsd: 1e8 }],
  [MEME, { category: 'meme', isSpam: false, isStable: false, liquidityUsd: 50_000 }],
  [JUP, { category: 'defi', isSpam: false, isStable: false, liquidityUsd: 3_000_000 }],
  [MSOL, { category: 'lst', isSpam: false, isStable: false, liquidityUsd: 50_000_000 }],
  [SPAM, { category: null, isSpam: true, isStable: false, liquidityUsd: 10 }],
  [DUST, { category: null, isSpam: false, isStable: false, liquidityUsd: 200_000 }],
]);

const trade = (at: string, fromMint: string, toMint: string, volumeUsd: number | null, protocol: string, txHash: string) =>
  ({ at: new Date(at), fromMint, toMint, volumeUsd, protocol, txHash });
const transfer = (at: string, direction: 'in' | 'out', mint: string, valueUsd: number | null, txHash: string) =>
  ({ at: new Date(at), direction, mint, valueUsd, txHash });

const input: PersonInput = {
  now: NOW,
  walletCount: 2,
  firstSeenAt: new Date('2025-11-20T00:00:00Z'),
  trades: [
    trade('2026-12-10T10:00:00Z', SOL_MINT, MEME, 100, 'raydium', 't1'),
    trade('2026-12-10T11:00:00Z', SOL_MINT, JUP, 300, 'orca', 't2'),
    trade('2026-11-01T09:00:00Z', USDC, MSOL, 200, 'orca', 't3'),
    trade('2026-11-01T10:00:00Z', MEME, SOL_MINT, 0.5, 'raydium', 't4'),
    trade('2025-12-01T08:00:00Z', JUP, USDC, null, 'meteora', 't5'),
  ],
  transfers: [
    transfer('2026-12-10T10:00:00Z', 'out', NATIVE_SOL, 100, 't1'), // the SOL leg of swap t1: not a transfer
    transfer('2026-12-05T00:00:00Z', 'in', USDC, 1000, 'x1'),
    transfer('2026-12-06T00:00:00Z', 'in', SPAM, 50, 'x2'),
    transfer('2026-12-07T00:00:00Z', 'out', JUP, 30, 'x3'),
  ],
  holdings: [
    { mint: NATIVE_SOL, valueUsd: 500, liquidityUsd: null },
    { mint: USDC, valueUsd: 1000, liquidityUsd: 1e8 },
    { mint: MEME, valueUsd: 300, liquidityUsd: 50_000 },
    { mint: JUP, valueUsd: 1200, liquidityUsd: 3_000_000 },
    { mint: MSOL, valueUsd: 2000, liquidityUsd: 50_000_000 },
    { mint: SPAM, valueUsd: 50, liquidityUsd: 10 },
    { mint: 'Unpriced111111111111111111111111111111111', valueUsd: null, liquidityUsd: null },
    { mint: DUST, valueUsd: 0.5, liquidityUsd: 200_000 },
  ],
  pnl: [
    { mint: MEME, realizedUsd: 50, unrealizedUsd: 20, buys: 1, sells: 1 },
    { mint: JUP, realizedUsd: -10, unrealizedUsd: 100, buys: 1, sells: 1 },
    { mint: SPAM, realizedUsd: 5, unrealizedUsd: 999, buys: 0, sells: 1 },
    { mint: MSOL, realizedUsd: null, unrealizedUsd: 30, buys: 1, sells: 0 },
  ],
  token: (mint) => TOKENS.get(mint),
};

describe('person metrics', () => {
  const facts = buildPersonFacts(input);

  it('builds daily token facts: buys are `to`, sells are `from`, flows are swaps and transfers, swap legs are not transfers', () => {
    const day = (d: string, mint: string) => facts.tokenDays.find((r) => r.day === d && r.mint === mint);
    expect(day('2026-12-10', SOL_MINT)).toMatchObject({ sellCount: 2, soldUsd: 400, outflowUsd: 400, buyCount: 0, transferOutCount: 0 });
    expect(day('2026-12-10', MEME)).toMatchObject({ buyCount: 1, boughtUsd: 100, inflowUsd: 100 });
    expect(day('2026-12-05', USDC)).toMatchObject({ transferInCount: 1, inflowUsd: 1000, buyCount: 0 });
    // spam keeps its row (the compiler leaves spam out) but is worth nothing
    expect(day('2026-12-06', SPAM)).toMatchObject({ transferInCount: 1, inflowUsd: 0 });
    expect(day('2026-12-07', JUP)).toMatchObject({ transferOutCount: 1, outflowUsd: 30 });
    expect(day('2025-12-01', JUP)).toMatchObject({ sellCount: 1, soldUsd: 0 });
    expect(day('2026-12-10', NATIVE_SOL)).toBeUndefined();
  });

  it('builds daily activity per tx type and DEX', () => {
    expect(facts.activityDays).toHaveLength(8);
    expect(facts.activityDays).toContainEqual({ day: '2026-12-10', txType: 'swap', protocol: 'orca', txCount: 1, pricedCount: 1, volumeUsd: 300 });
    expect(facts.activityDays).toContainEqual({ day: '2025-12-01', txType: 'swap', protocol: 'meteora', txCount: 1, pricedCount: 0, volumeUsd: 0 });
    expect(facts.activityDays).toContainEqual({ day: '2026-12-06', txType: 'transfer', protocol: '', txCount: 1, pricedCount: 0, volumeUsd: 0 });
  });

  it('values the latest close: spam and unpriced left out, buckets add up to the portfolio', () => {
    expect(facts.metrics).toMatchObject({
      portfolioUsd: 5000.5, sizeBand: 'fish', dryPowderUsd: 1500, buyingPowerUsd: 4700.5,
      holdingsStablecoinUsd: 1000, holdingsStakingUsd: 2000, holdingsLongtailUsd: 300.5, holdingsIdleUsd: 1700, distinctTokensHeld: 5,
    });
  });

  it('measures activity from the daily facts', () => {
    expect(facts.metrics).toMatchObject({
      txCount: 8, totalVolumeUsd: 1630.5, volumeUsd365d: 1630.5, activeMonths: 3, firstSeen: '2025-12-01', lastSeen: '2026-12-10',
      walletAgeDays: 387, inactiveDays: 2, maxTradesPerDay: 2, usdCoveragePct: 0.8, topProtocol: 'orca', topCategory: 'defi', walletCount: 2,
    });
  });

  it('sums PnL: realized for every token, unrealized without spam; win rate over closed tokens', () => {
    expect(facts.metrics).toMatchObject({ realizedPnlUsd: 45, unrealizedPnlUsd: 150, netPnlUsd: 195, tokensTraded: 4, winRatePct: 0.6667 });
  });

  it('scores the behaviour', () => {
    expect(facts.metrics).toMatchObject({
      scoreHolder: 0.517, scoreTrader: 0.0473, scoreRecency: 1, scoreDefiNative: 0.8326, scoreDegen: 0.1674, scoreAirdropFarmer: 0.5,
      scoreLowValueActivity: 0, scoreBot: 0.02,
    });
  });

  it('keeps a profile for the people screens and the app summary', () => {
    expect(facts.profile.categoryTraded).toEqual({ defi: 300, lst: 200, meme: 100.5 });
    expect(facts.profile.categoryHeld).toEqual({ lst: 2000, defi: 1200, stablecoin: 1000, l1: 500, meme: 300, uncategorized: 0.5 });
    expect(facts.profile.protocols).toEqual({ raydium: { txs: 2, usd: 100.5 }, orca: { txs: 2, usd: 500 }, meteora: { txs: 1, usd: 0 } });
    expect(facts.profile.months).toEqual([
      { month: '2026-11', txCount: 2, traded: { lst: 200, meme: 0.5 } },
      { month: '2026-12', txCount: 5, traded: { defi: 300, meme: 100 } },
    ]);
  });

  it('gives a person with nothing all zeros', () => {
    const empty = buildPersonFacts({ ...input, walletCount: 0, firstSeenAt: null, trades: [], transfers: [], holdings: [], pnl: [] });
    expect(empty.tokenDays).toEqual([]);
    expect(empty.activityDays).toEqual([]);
    expect(empty.metrics).toMatchObject({
      portfolioUsd: 0, sizeBand: 'shrimp', txCount: 0, walletAgeDays: null, inactiveDays: null, firstSeen: null, winRatePct: null, usdCoveragePct: null,
      topCategory: null, topProtocol: null, scoreHolder: 0, scoreRecency: 0, scoreBot: 0,
    });
  });

  it('counts dust trades once there are ten priced ones', () => {
    const trades = Array.from({ length: 10 }, (_, i) => trade(`2026-12-0${i % 9 + 1}T10:00:00Z`, SOL_MINT, MEME, i < 3 ? 0.4 : 20, 'raydium', `d${i}`));
    expect(buildPersonFacts({ ...input, trades, transfers: [] }).metrics.scoreLowValueActivity).toBe(0.3);
  });
});
