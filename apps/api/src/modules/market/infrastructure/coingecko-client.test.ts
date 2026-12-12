import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Env } from '../../../shared/config/env.js';
import { buildCampaignDraft, type DraftSource } from '../domain/campaign-draft.js';
import { distinctBaseTokens, valueUsd } from '../domain/market.js';
import { assessTokenHealth } from '../domain/token-health.js';
import { CoinGeckoClient } from './coingecko-client.js';

// trimmed real CoinGecko answers recorded on 12 Dec 2026 (no key inside)
const fixture = (name: string): unknown => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8'));
const BONK = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const BEAT = '3yEaiiDXzAsvSkEpoksMH6UPMhoMym1bwDTfqyd4pump';
const ROUTES: [RegExp, string][] = [
  [/\/coins\/bonk\?/, 'coin-bonk'],
  [new RegExp(`/tokens/${BONK}/pools`), 'pools-bonk'],
  [new RegExp(`/tokens/${BONK}/info`), 'info-bonk'],
  [new RegExp(`/tokens/${BONK}$`), 'token-bonk'],
  [new RegExp(`/tokens/${BEAT}/pools`), 'pools-beat'],
  [new RegExp(`/tokens/${BEAT}/info`), 'info-beat'],
  [new RegExp(`/tokens/${BEAT}/top_holders`), 'holders-beat'],
  [new RegExp(`/tokens/${BEAT}$`), 'token-beat'],
  [/trending_pools/, 'trending'],
  [/\/wallets\/[^/]+\/balances/, 'wallet-balances'],
  [/\/wallets\/[^/]+\/pnl/, 'wallet-pnl'],
  [/\/solana\/wallets\/[^/]+\/trades/, 'wallet-trades'],
  [/\/pools\/[^/]+\/trades/, 'pool-trades'],
];

const calls: string[] = [];
function stubFetch() {
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    calls.push(url);
    expect((init.headers as Record<string, string>)['x-cg-pro-api-key']).toBe('test-key-123');
    const route = ROUTES.find(([pattern]) => pattern.test(url.split('?')[0]!) || pattern.test(url));
    if (!route) return new Response('{"error":"not found"}', { status: 404 });
    return new Response(JSON.stringify(fixture(route[1])), { status: 200 });
  });
}
const client = (key: string | null = 'test-key-123') =>
  new CoinGeckoClient({ COINGECKO_API_KEY: key ?? undefined, COINGECKO_API_PLAN: 'pro' } as Env);

afterEach(() => {
  vi.unstubAllGlobals();
  calls.length = 0;
});

async function source(cg: CoinGeckoClient, mint: string, coinId: string | null): Promise<DraftSource> {
  const token = (await cg.token(mint))!;
  return {
    mint, token, coin: coinId ? await cg.coin(coinId) : null, info: await cg.tokenInfo(mint), pools: await cg.tokenPools(mint),
    holders: await cg.topHolders(mint), now: new Date('2026-12-12T15:00:00Z'),
  };
}

function expectSound(questions: { prompt: { tr: string; en: string }; options: { tr: string; en: string }[]; correctIndex: number }[]) {
  for (const q of questions) {
    expect(q.options.length).toBeGreaterThanOrEqual(3);
    expect(q.options.length).toBeLessThanOrEqual(6);
    expect(q.correctIndex).toBeLessThan(q.options.length);
    // no option repeats, so a distractor can never equal the answer
    expect(new Set(q.options.map((o) => o.en)).size).toBe(q.options.length);
    expect(new Set(q.options.map((o) => o.tr)).size).toBe(q.options.length);
    expect(q.prompt.tr).not.toBe('');
    expect(q.prompt.en).not.toBe('');
  }
}
const answers = (questions: { options: { en: string }[]; correctIndex: number }[]) => questions.map((q) => q.options[q.correctIndex]!.en);

describe('CoinGeckoClient', () => {
  it('maps a listed coin and its Solana token', async () => {
    stubFetch();
    const cg = client();
    const coin = (await cg.coin('bonk'))!;
    expect(coin).toMatchObject({ id: 'bonk', name: 'Bonk', solanaMint: BONK, assetPlatformId: 'solana', marketCapRank: 157 });
    expect(coin.categories).toContain('Meme');
    expect(coin.sparkline7d.length).toBeGreaterThan(10);
    expect(await cg.token(BONK)).toMatchObject({ mint: BONK, symbol: 'Bonk', decimals: 5, coinId: 'bonk' });
    const pools = await cg.tokenPools(BONK);
    expect(pools[0]).toMatchObject({ dex: 'Orca', baseMint: BONK });
    // cached: asking again makes no new request
    const before = calls.length;
    await cg.coin('bonk');
    expect(calls.length).toBe(before);
  });

  it('says unavailable without a key and null for an unknown coin', async () => {
    stubFetch();
    await expect(client(null).coin('bonk')).rejects.toMatchObject({ kind: 'unavailable', code: 'market_unavailable' });
    expect(await client().coin('no-such-coin')).toBeNull();
  });

  it('turns trending pools into one row per long-tail token', async () => {
    stubFetch();
    const pools = distinctBaseTokens(await client().trendingPools());
    expect(pools.length).toBeGreaterThan(3);
    expect(new Set(pools.map((p) => p.baseMint)).size).toBe(pools.length);
    expect(pools.every((p) => p.baseToken?.symbol && p.dex)).toBe(true);
  });
});

describe('buildCampaignDraft', () => {
  it('builds a BONK quiz from its coin page and onchain data', async () => {
    stubFetch();
    const draft = buildCampaignDraft(await source(client(), BONK, 'bonk'));
    const { input } = draft;
    expect(input).toMatchObject({
      title: { en: 'Bonk (BONK) quiz', tr: 'Bonk (BONK) bilgi yarışması' }, sponsor: 'Bonk', tokenAddress: BONK, eligibility: 'holding',
    });
    expect(input.questions.length).toBeGreaterThanOrEqual(5);
    expect(input.questions.length).toBeLessThanOrEqual(8);
    expectSound(input.questions);
    expect(answers(input.questions)).toEqual(expect.arrayContaining(['Meme', '2023', 'Orca', '101–250', '25–50%', 'More than 1,000,000', 'Solana', '2024']));
    expect(input.content.map((c) => c.title.en)).toEqual(['About Bonk', 'Key facts']);
    expect(input.content[1]!.body.en).toContain('Market cap rank: #157');
    expect(input.content[1]!.body.en).toContain('Source: CoinGecko');
    for (const c of input.content) expect(c.body.en.length).toBeLessThanOrEqual(2000);
    // deterministic: the same data gives the same quiz
    expect(buildCampaignDraft(await source(client(), BONK, 'bonk')).input).toEqual(input);
  });

  it('builds a quiz for a long-tail token known only by its mint', async () => {
    stubFetch();
    const { input, facts } = buildCampaignDraft(await source(client(), BEAT, null));
    expect(input).toMatchObject({ title: { en: 'Heartbeat (BEAT) quiz' }, tokenAddress: BEAT });
    expect(facts).toMatchObject({ category: 'Pump Fun', native: 'solana', rank: null });
    expect(input.questions.length).toBeGreaterThanOrEqual(5);
    expectSound(input.questions);
    expect(answers(input.questions)).toEqual(expect.arrayContaining(['Pump Fun', 'Solana', 'BEAT', 'Dec 2026', '10–25%']));
  });

  it('reads the trust signals a health card needs and rates a day-old pump token high risk', async () => {
    stubFetch();
    const cg = client();
    expect(await cg.tokenInfo(BONK)).toMatchObject({
      gtScore: 54.51208441558442, gtVerified: true, mintAuthority: false, freezeAuthority: false, honeypot: null, developerHoldingPct: 0,
      gtScoreDetails: { pool: 62.857, transaction: 64, creation: 100, info: 100, holders: 68.75 }, top10Pct: 40.3839, holdersCount: 1015312,
    });
    const s = await source(cg, BEAT, null);
    const card = assessTokenHealth({ mint: BEAT, coin: null, token: s.token, info: s.info, pools: s.pools, now: s.now });
    expect(card).toMatchObject({ symbol: 'BEAT', gtScore: 71.42857142857143, gtVerified: false, risk: 'high' });
    expect(card.checks.find((c) => c.id === 'age')).toMatchObject({ level: 'risk', title: { en: 'Brand-new market' } });
  });
});

describe('wallet data', () => {
  it('reads a wallet\'s holdings, PnL and trades, and a pool\'s trades', async () => {
    stubFetch();
    const cg = client();
    const wallet = 'HYe4vSaEGqQKnDrxWDrk3o5H2gznv7qtij5G6NNG8WHd';
    const balances = await cg.walletBalances(wallet);
    expect(balances).toMatchObject({ totalValueUsd: 2811.63702220879, holdingsCount: 634 });
    expect(balances!.holdings[0]).toMatchObject({ native: true, symbol: 'SOL', coinId: 'solana', balance: '43.762013798', valueUsd: 2537.15488598048, liquidityUsd: 15659915000 });
    expect(balances!.holdings.map((h) => h.symbol)).toEqual(['SOL', 'DP', 'USDT', 'LUCE']);
    const pnl = await cg.walletPnl(wallet);
    expect(pnl).toMatchObject({ realizedUsd: 31047510.654258966, unrealizedUsd: -13472055.351812389, tokensTraded: 382 });
    expect(pnl!.tokens[0]).toMatchObject({ symbol: 'USDT', buys: 5172315, sells: 5671973 });
    const trades = await cg.walletTrades(wallet);
    expect(trades).toHaveLength(3);
    expect(trades[0]).toMatchObject({ trader: wallet, dex: 'orca', at: '2026-12-12T17:44:03Z' });
    expect(calls.some((u) => u.includes(`/onchain/wallets/${wallet}/balances?networks=solana`))).toBe(true);
    const pool = await cg.poolTrades('C1MgLojNLWBKADvu9BHdtgzz1oZX4dZ5zGdGcgvvW8Wz');
    expect(pool[0]).toMatchObject({ kind: 'sell', trader: wallet, poolAddress: 'C1MgLojNLWBKADvu9BHdtgzz1oZX4dZ5zGdGcgvvW8Wz' });
  });
});

describe('valueUsd', () => {
  it('values a holding exactly, rounding down to a micro-dollar', () => {
    expect(valueUsd({ units: 1_000_000_00000n, decimals: 5 }, '0.00002')).toBe('20');
    expect(valueUsd({ units: 123_456_789n, decimals: 6 }, '0.000827091069750559538806384')).toBe('0.10211');
    expect(valueUsd({ units: 0n, decimals: 9 }, '150.5')).toBe('0');
  });
});
