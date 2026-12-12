import { describe, expect, it } from 'vitest';
import type { CoinInfo, OnchainToken, OnchainTokenInfo, Pool } from './market.js';
import { assessTokenHealth, type HealthSource } from './token-health.js';

const MINT = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const NOW = new Date('2026-12-12T12:00:00Z');

const token = (over: Partial<OnchainToken> = {}): OnchainToken => ({
  mint: MINT, name: 'Tok', symbol: 'tok', decimals: 6, imageUrl: null, coinId: null, priceUsd: 1, fdvUsd: 10_000_000,
  marketCapUsd: null, volume24hUsd: 2_000_000, liquidityUsd: 3_000_000, ...over,
});
const info = (over: Partial<OnchainTokenInfo> = {}): OnchainTokenInfo => ({
  mint: MINT, description: '', categories: [], websites: [], twitter: null, imageUrl: null, holdersCount: 50_000, top10Pct: 20,
  gtScore: 80, gtScoreDetails: { pool: 80, transaction: 80, creation: 80, info: 80, holders: 80 }, gtVerified: true,
  mintAuthority: false, freezeAuthority: false, honeypot: null, developerHoldingPct: 0, ...over,
});
const pool = (over: Partial<Pool> = {}): Pool => ({
  address: 'P1', name: 'TOK / SOL', dex: 'Raydium', liquidityUsd: 3_000_000, volume24hUsd: 2_000_000, change24hPct: 2, priceUsd: 1,
  createdAt: '2025-01-01T00:00:00Z', trades24h: { buys: 600, sells: 500, buyers: 200, sellers: 180 }, baseMint: MINT, baseToken: null, ...over,
});
const coin = (over: Partial<CoinInfo> = {}): CoinInfo => ({
  id: 'tok', symbol: 'tok', name: 'Tok', description: { en: '', tr: '' }, categories: [], imageUrl: null, homepage: null, twitter: null,
  genesisDate: null, marketCapRank: 100, priceUsd: 1, change24hPct: 2, marketCapUsd: 9_000_000, fdvUsd: 10_000_000, volume24hUsd: 2_000_000,
  athUsd: 2, athDate: '2025-03-01T00:00:00Z', athChangePct: -50, change7dPct: 5, change30dPct: -10, circulatingSupply: 900, maxSupply: 1000,
  totalSupply: 1000, assetPlatformId: 'solana', solanaMint: MINT, sparkline7d: [], ...over,
});
const source = (over: Partial<HealthSource> = {}): HealthSource => ({ mint: MINT, coin: coin(), token: token(), info: info(), pools: [pool()], now: NOW, ...over });
const levels = (s: HealthSource) => Object.fromEntries(assessTokenHealth(s).checks.map((c) => [c.id, c.level]));

describe('assessTokenHealth', () => {
  it('calls a deep, old, spread-out token with revoked authorities low risk', () => {
    const card = assessTokenHealth(source());
    expect(card).toMatchObject({ mint: MINT, name: 'Tok', symbol: 'TOK', risk: 'low', gtScore: 80, gtVerified: true, holdersCount: 50_000, top10Pct: 20 });
    expect(levels(source())).toEqual({
      authorities: 'good', concentration: 'good', developer: 'good', liquidity: 'good', age: 'good', activity: 'good',
      turnover: 'good', volatility: 'good', drawdown: 'good', supply: 'good',
    });
    // every check speaks both languages
    for (const c of card.checks) for (const t of [c.title, c.detail]) expect(t.tr && t.en).toBeTruthy();
  });

  it('flags an active mint authority or a honeypot as high risk on its own', () => {
    expect(assessTokenHealth(source({ info: info({ mintAuthority: true }) })).risk).toBe('high');
    expect(assessTokenHealth(source({ info: info({ honeypot: true }) })).risk).toBe('high');
    // a freeze authority alone (stablecoins have one) is a caution, not a red flag
    const frozen = assessTokenHealth(source({ info: info({ freezeAuthority: true }) }));
    expect(frozen.checks.find((c) => c.id === 'authorities')).toMatchObject({ level: 'watch', title: { en: 'Freeze authority active' } });
    expect(frozen.risk).toBe('low');
  });

  it('reads a fresh pump with thin liquidity and concentrated holders as high risk', () => {
    const s = source({
      coin: null,
      token: token({ liquidityUsd: 60_000, volume24hUsd: 3_000_000 }),
      info: info({ top10Pct: 72, developerHoldingPct: 8 }),
      pools: [pool({ liquidityUsd: 60_000, createdAt: '2026-12-10T00:00:00Z', change24hPct: 340, trades24h: { buys: 20, sells: 9, buyers: 10, sellers: 5 } })],
    });
    expect(levels(s)).toEqual({
      authorities: 'good', concentration: 'risk', developer: 'watch', liquidity: 'risk', age: 'risk', activity: 'watch', turnover: 'watch', volatility: 'risk',
    });
    const card = assessTokenHealth(s);
    expect(card.risk).toBe('high');
    expect(card.checks.find((c) => c.id === 'age')!.detail.en).toBe('The first pool opened on 2026-12-10 (2 days ago).');
    expect(card.checks.find((c) => c.id === 'volatility')!.detail).toEqual({ tr: 'Fiyat değişimi: 24 sa +%340,0.', en: 'Price change: 24h +340.0%.' });
  });

  it('is medium with one red flag or several cautions', () => {
    expect(assessTokenHealth(source({ info: info({ top10Pct: 65 }) })).risk).toBe('medium');
    const cautions = source({ coin: coin({ athChangePct: -92, circulatingSupply: 300 }), info: info({ top10Pct: 45 }) });
    expect(levels(cautions)).toMatchObject({ drawdown: 'watch', supply: 'watch', concentration: 'watch' });
    expect(assessTokenHealth(cautions).risk).toBe('medium');
  });

  it('notices selling pressure and wash-like volume', () => {
    const s = source({ coin: coin({ volume24hUsd: 90_000_000 }), pools: [pool({ trades24h: { buys: 100, sells: 400, buyers: 50, sellers: 300 } })] });
    expect(levels(s)).toMatchObject({ activity: 'watch', turnover: 'watch' });
    expect(assessTokenHealth(s).checks.find((c) => c.id === 'activity')!.title.en).toBe('Selling pressure');
  });

  it('leaves out what CoinGecko does not know instead of guessing', () => {
    const bare = assessTokenHealth({ mint: MINT, coin: null, token: token({ liquidityUsd: null, volume24hUsd: null }), info: null, pools: [], now: NOW });
    expect(bare.checks).toEqual([]);
    expect(bare).toMatchObject({ risk: 'low', gtScore: null, gtVerified: false, holdersCount: null });
  });
});
