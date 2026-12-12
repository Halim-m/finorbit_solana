import { describe, expect, it } from 'vitest';
import type { Trade, WalletBalances, WalletHolding } from './market.js';
import { walletActivity, walletSegments } from './wallet-profile.js';

const NOW = new Date('2026-12-12T18:00:00Z');
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000).toISOString();
const trade = (h: number, kind: 'buy' | 'sell' = 'buy', volumeUsd = 10): Trade => ({
  txHash: `tx${h}${kind}`, at: hoursAgo(h), trader: 'W', kind, fromMint: 'a', toMint: 'b', fromAmount: '1', toAmount: '1', volumeUsd, poolAddress: null, dex: null,
});
const holding = (mint: string, valueUsd: number, over: Partial<WalletHolding> = {}): WalletHolding => ({
  mint, native: false, name: mint, symbol: mint, coinId: null, balance: '1', priceUsd: 1, valueUsd, change24hPct: null, liquidityUsd: 50_000_000, ...over,
});
const wallet = (holdings: WalletHolding[]): WalletBalances => ({ totalValueUsd: holdings.reduce((s, h) => s + (h.valueUsd ?? 0), 0), holdingsCount: holdings.length, holdings });

describe('walletActivity', () => {
  it('counts trades by window and sums the volume', () => {
    expect(walletActivity([trade(1), trade(30, 'sell', 5), trade(24 * 10)], NOW)).toEqual({
      sampled: 3, trades24h: 1, trades7d: 2, lastTradeAt: hoursAgo(1), buys: 2, sells: 1, volumeUsd: 25,
    });
    expect(walletActivity([], NOW)).toMatchObject({ sampled: 0, lastTradeAt: null, volumeUsd: 0 });
  });
});

describe('walletSegments', () => {
  const seg = (balances: WalletBalances | null, trades: Trade[], pnl: { realizedUsd: number; unrealizedUsd: number } | null = null) =>
    walletSegments({ balances, pnl: pnl && { ...pnl, tokensTraded: 1, tokens: [] }, activity: walletActivity(trades, NOW), now: NOW });

  it('sizes a wallet by its value', () => {
    expect(seg(wallet([holding('SOL', 250_000, { native: true })]), [])[0]).toBe('whale');
    expect(seg(wallet([holding('SOL', 5_000, { native: true })]), [])[0]).toBe('mid_size');
    expect(seg(wallet([holding('SOL', 50, { native: true })]), [])[0]).toBe('small');
    expect(seg(null, [])[0]).toBe('small');
  });

  it('tells a bot from a trader, an occasional user and a dormant wallet', () => {
    expect(seg(null, Array.from({ length: 100 }, (_, i) => trade(i / 10)))).toContain('bot_like');
    expect(seg(null, Array.from({ length: 12 }, (_, i) => trade(i * 10)))).toContain('active_trader');
    expect(seg(null, [trade(24 * 20)])).toContain('occasional');
    expect(seg(null, [trade(24 * 60)])).toContain('dormant');
  });

  it('reads what the wallet holds and whether it made money', () => {
    expect(seg(wallet([holding(USDC, 900), holding('SOL', 100, { native: true })]), [])).toEqual(['mid_size', 'dormant', 'stable_heavy', 'concentrated']);
    expect(seg(wallet([holding('PUMP', 700, { liquidityUsd: 40_000 }), holding('SOL', 300, { native: true })]), [], { realizedUsd: -50, unrealizedUsd: 10 }))
      .toEqual(['mid_size', 'dormant', 'long_tail', 'in_loss']);
    expect(seg(null, [], { realizedUsd: 500, unrealizedUsd: -100 })).toContain('in_profit');
  });
});
