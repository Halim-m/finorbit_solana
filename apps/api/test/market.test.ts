import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Pool as PgPool } from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { MARKET_DATA, TOKEN_BALANCES, type MarketData, type TokenBalances } from '../src/modules/market/index.js';
import { POOL } from '../src/shared/db/tokens.js';
import { DomainError } from '../src/shared/kernel/domain-error.js';
import { createFlow } from './flow.js';
import { buildApp } from './support.js';

const MINT = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const OTHER = '3yEaiiDXzAsvSkEpoksMH6UPMhoMym1bwDTfqyd4pump';
const TRADER_A = 'HYe4vSaEGqQKnDrxWDrk3o5H2gznv7qtij5G6NNG8WHd';
const BOT = '4XBqViD1XYF1qHrErrsXBzDrCapvP9fEFX4LPjXZi9YU';

// what the chain holds per owner (base units, 5 decimals like BONK) and whether the outside world answers
const held = new Map<string, bigint>();
let down = false;
const fail = (): never => {
  throw new DomainError('unavailable', 'market_unavailable');
};

const pool = (dex: string, liquidityUsd: number, createdAt: string) => ({
  address: `${dex}Pool1111111111111111111111111111111`.slice(0, 40), name: 'Bonk / SOL', dex, liquidityUsd, volume24hUsd: 1000,
  change24hPct: 1.5, priceUsd: 0.00002, createdAt, trades24h: { buys: 400, sells: 300, buyers: 120, sellers: 90 }, baseMint: MINT, baseToken: null,
});

const market: MarketData = {
  coin: async (id) => (down ? fail() : id === 'bonk' ? {
    id: 'bonk', symbol: 'bonk', name: 'Bonk', description: { en: 'Bonk is a dog coin on Solana.', tr: '' }, categories: ['Solana Ecosystem', 'Meme'],
    imageUrl: 'https://img.example/bonk.png', homepage: 'https://bonkcoin.com', twitter: 'bonk_inu', genesisDate: '2022-12-25', marketCapRank: 157,
    priceUsd: 0.00002, change24hPct: 1.7, marketCapUsd: 165_000_000, fdvUsd: 170_000_000, volume24hUsd: 20_000_000, athUsd: 0.00005825,
    athDate: '2024-11-19T20:01:06.000Z', athChangePct: -65.7, change7dPct: 4.2, change30dPct: -12.5, circulatingSupply: 88e12, maxSupply: 88.8e12, totalSupply: 88.8e12,
    assetPlatformId: 'solana', solanaMint: MINT, sparkline7d: [1, 2, 3],
  } : null),
  token: async (mint) => (down ? fail() : mint === MINT ? {
    mint, name: 'Bonk', symbol: 'Bonk', decimals: 5, imageUrl: null, coinId: 'bonk', priceUsd: 0.00002, fdvUsd: 170_000_000,
    marketCapUsd: null, volume24hUsd: 5_000_000, liquidityUsd: 500_000,
  } : null),
  tokenInfo: async () => (down ? fail() : { mint: MINT, description: '', categories: [], websites: [], twitter: null, imageUrl: null, holdersCount: 980_000, top10Pct: 38.2,
    gtScore: 54.5, gtScoreDetails: { pool: 62.9, transaction: 64, creation: 100, info: 100, holders: 68.8 }, gtVerified: true, mintAuthority: false, freezeAuthority: false, honeypot: null, developerHoldingPct: 0 }),
  tokenPools: async () => (down ? fail() : [pool('Meteora', 140_000, '2026-05-01T00:00:00Z'), pool('Orca', 180_000, '2023-07-05T00:00:00Z')]),
  // $0.00002 per BONK
  tokenPrices: async (mints) => (down ? fail() : new Map(mints.filter((m) => m === MINT).map((m) => [m, '0.00002']))),
  topHolders: async () => (down ? fail() : [{ rank: 1, address: '51yZyDSnec4xnUv7XLRVYcDyV4x3wUtzrDcRaYbmQU5j', label: null, amount: '9345595173273.73', percentage: 10.6, valueUsd: 17_602_482.71 }]),
  trendingPools: async () => (down ? fail() : [
    { ...pool('PumpSwap', 360_000, '2026-02-05T09:01:05Z'), baseMint: OTHER, baseToken: { mint: OTHER, name: 'Heartbeat', symbol: 'BEAT', imageUrl: null, coinId: null } },
    { ...pool('Raydium', 50_000, '2026-02-05T09:01:05Z'), baseMint: OTHER, baseToken: null },
    { ...pool('Orca', 9_000_000, '2021-01-01T00:00:00Z'), baseMint: 'So11111111111111111111111111111111111111112', baseToken: null },
  ]),
  newPools: async () => [],
  poolPrices7d: async () => [1, 2],
  poolTrades: async (pool) => (down ? fail() : [1, 2, 3].map((i) => ({
    txHash: `${pool}-${i}`, at: new Date(Date.now() - i * 60_000).toISOString(), trader: i === 3 ? TRADER_A : i === 2 ? BOT : `${pool.slice(0, 6)}Trader${i}`.padEnd(44, '1').slice(0, 44),
    kind: 'buy' as const, fromMint: 'So11111111111111111111111111111111111111112', toMint: OTHER, fromAmount: '1', toAmount: '100', volumeUsd: 150, poolAddress: pool, dex: 'pumpswap',
  }))),
  walletBalances: async (address) => (down ? fail() : address === TRADER_A ? {
    totalValueUsd: 12_500, holdingsCount: 3, holdings: [
      { mint: '11111111111111111111111111111111', native: true, name: 'Solana', symbol: 'SOL', coinId: 'solana', balance: '50', priceUsd: 200, valueUsd: 10_000, change24hPct: 1, liquidityUsd: 1e10 },
      { mint: MINT, native: false, name: 'Bonk', symbol: 'Bonk', coinId: 'bonk', balance: '100000000', priceUsd: 0.00002, valueUsd: 2_000, change24hPct: 2, liquidityUsd: 500_000 },
      { mint: OTHER, native: false, name: 'Heartbeat', symbol: 'BEAT', coinId: null, balance: '1000', priceUsd: 0.5, valueUsd: 500, change24hPct: 40, liquidityUsd: 90_000 },
    ],
  } : null),
  walletPnl: async () => ({ realizedUsd: 1_200, unrealizedUsd: -300, tokensTraded: 2, tokens: [
    { mint: MINT, name: 'Bonk', symbol: 'Bonk', realizedUsd: 1_000, unrealizedUsd: -100, buys: 4, sells: 2, boughtUsd: 3_000, soldUsd: 4_000 },
    { mint: OTHER, name: 'Heartbeat', symbol: 'BEAT', realizedUsd: 200, unrealizedUsd: -200, buys: 1, sells: 1, boughtUsd: 100, soldUsd: 300 },
  ] }),
  // a bot: a hundred trades in the last hour and a half
  walletTrades: async (address) => (address === BOT ? Array.from({ length: 100 }, (_, i) => ({
    txHash: `b${i}`, at: new Date(Date.now() - i * 50_000).toISOString(), trader: address, kind: 'buy' as const,
    fromMint: 'So11111111111111111111111111111111111111112', toMint: OTHER, fromAmount: '1', toAmount: '1', volumeUsd: 5, poolAddress: null, dex: 'pumpswap',
  })) : Array.from({ length: address === TRADER_A ? 12 : 0 }, (_, i) => ({
    txHash: `w${i}`, at: new Date(Date.now() - i * 3_600_000).toISOString(), trader: address, kind: (i % 2 ? 'sell' : 'buy') as 'buy' | 'sell',
    fromMint: 'So11111111111111111111111111111111111111112', toMint: MINT, fromAmount: '1', toAmount: '50000', volumeUsd: 200, poolAddress: null, dex: 'orca',
  }))),
};
const balances: TokenBalances = {
  balanceOf: async (owners, mint) => {
    if (down) fail();
    expect(mint).toBe(MINT);
    return { units: owners.reduce((sum, o) => sum + (held.get(o) ?? 0n), 0n), decimals: 5 };
  },
};

let app: NestFastifyApplication;
let db: PgPool;
const flow = createFlow(() => app, 'mk');
let admin: Awaited<ReturnType<typeof flow.newUser>>;

beforeAll(async () => {
  app = await buildApp(inject('databaseUrl'), {}, [[MARKET_DATA, market], [TOKEN_BALANCES, balances]]);
  db = app.get<PgPool>(POOL);
  admin = await flow.newUser('admin@example.com');
});
afterAll(() => app.close());

const tiers = [
  { name: 'Whale', rewardPerUser: '20', maxWinners: 2, minHoldingUsd: '1000' },
  { name: 'Holder', rewardPerUser: '5', maxWinners: 10, minHoldingUsd: '10' },
];

async function onboardedParticipant() {
  const who = await flow.participant();
  await db.query('update core.users set onboarded_at = now() where id = $1', [who.user.id]);
  return who;
}

describe('holding-based eligibility', () => {
  it('publishes without a list and lets in whoever holds enough, at the tier their holding meets, with an audit snapshot', async () => {
    const { id, published } = await flow.createAndPublish(admin.accessToken, { eligibility: 'holding', tiers, tokenAddress: MINT });
    expect(published.statusCode, published.body).toBe(200);
    expect(published.json()).toMatchObject({ eligibility: 'holding', tiers: [{ minHoldingUsd: '1000' }, { minHoldingUsd: '10' }] });

    const small = await onboardedParticipant();
    const whale = await onboardedParticipant();
    const none = await onboardedParticipant();
    held.set(small.account.address, 1_000_000_00000n); // 1M BONK = $20
    held.set(whale.account.address, 100_000_000_00000n); // 100M BONK = $2000
    held.set(none.account.address, 100_000_00000n); // 100k BONK = $2

    // before joining: the requirement is visible, no tier yet
    const view = (await flow.api('GET', `/campaigns/${id}`, small.token)).json();
    expect(view.eligibility).toEqual({
      eligible: false, tier: null, rule: 'holding',
      holding: { mint: MINT, snapshot: null, tiers: [
        { name: 'Holder', minHoldingUsd: '10', rewardPerUser: '5.000000', maxWinners: 10 },
        { name: 'Whale', minHoldingUsd: '1000', rewardPerUser: '20.000000', maxWinners: 2 },
      ] },
    });

    // the explicit check values the holding now
    const check = await flow.api('GET', `/campaigns/${id}/eligibility/check`, small.token);
    expect(check.statusCode, check.body).toBe(200);
    expect(check.json()).toMatchObject({
      rule: 'holding', mint: MINT, tier: { name: 'Holder' }, joinedTier: null, source: 'coingecko',
      snapshot: { wallets: [small.account.address], amount: '1000000', priceUsd: '0.00002', valueUsd: '20' },
    });

    expect((await flow.api('POST', `/campaigns/${id}/join`, none.token)).json()).toMatchObject({ code: 'not_eligible' });

    const joined = await flow.api('POST', `/campaigns/${id}/join`, small.token);
    expect(joined.statusCode, joined.body).toBe(200);
    expect(joined.json().eligibility).toMatchObject({ eligible: true, tier: { name: 'Holder' }, holding: { snapshot: { valueUsd: '20' } } });
    expect((await flow.api('POST', `/campaigns/${id}/join`, whale.token)).json().eligibility.tier.name).toBe('Whale');

    // the snapshot is stored with the participation
    const { rows } = await db.query('select holding, tier_id from core.participations where campaign_id = $1 and user_id = $2', [id, small.user.id]);
    expect(rows[0].holding).toMatchObject({ valueUsd: '20', amount: '1000000', wallets: [small.account.address] });

    // selling afterwards changes nothing about the tier already given
    held.set(small.account.address, 0n);
    expect((await flow.api('POST', `/campaigns/${id}/join`, small.token)).json().eligibility.tier.name).toBe('Holder');
    expect((await flow.api('GET', `/campaigns/${id}/eligibility/check`, small.token)).json()).toMatchObject({ tier: null, joinedTier: 'Holder' });

    // and they play like anyone else
    const done = await flow.play(small.token, id);
    expect(done.json()).toMatchObject({ finished: true, outcome: 'won' });
  });

  it('needs a proven Solana wallet, and never guesses when the chain or CoinGecko is down', async () => {
    const { id } = await flow.createAndPublish(admin.accessToken, { eligibility: 'holding', tiers, tokenAddress: MINT });
    const walletless = await flow.newUser();
    await db.query('update core.users set onboarded_at = now() where id = $1', [walletless.user.id]);
    expect((await flow.api('POST', `/campaigns/${id}/join`, walletless.accessToken)).json()).toEqual({ code: 'solana_wallet_required' });

    const who = await onboardedParticipant();
    held.set(who.account.address, 100_000_000_00000n);
    down = true;
    try {
      const res = await flow.api('POST', `/campaigns/${id}/join`, who.token);
      expect(res.statusCode).toBe(503);
      expect(res.json()).toEqual({ code: 'market_unavailable' });
      expect((await flow.api('GET', `/campaigns/${id}/market`, who.token)).statusCode).toBe(503);
    } finally {
      down = false;
    }
    expect((await flow.api('POST', `/campaigns/${id}/join`, who.token)).statusCode).toBe(200);
  });

  it('refuses to publish a holding campaign whose tiers have no minimum', async () => {
    const { published } = await flow.createAndPublish(admin.accessToken, {
      eligibility: 'holding', tokenAddress: MINT, tiers: [{ name: 'Gold', rewardPerUser: '10', maxWinners: 5 }],
    });
    expect(published.json()).toMatchObject({ code: 'cannot_publish', details: { problems: ['holding_minimum_missing'] } });
  });

  it('keeps the list rule working with case-sensitive Solana addresses', async () => {
    const who = await onboardedParticipant();
    const { id, published } = await flow.createAndPublish(admin.accessToken, { eligible: [{ address: who.account.address, tierPosition: 0 }] });
    expect(published.statusCode, published.body).toBe(200);
    expect(published.json().eligibleAccounts).toBe(1);
    const view = (await flow.api('GET', `/campaigns/${id}`, who.token)).json();
    expect(view.eligibility).toMatchObject({ eligible: true, rule: 'list', holding: null });
    // the same address in another case is a different (unknown) wallet; i and o have no upper case in base58
    const changed = who.account.address.replace(/[a-hjkmnp-z]/, (c: string) => c.toUpperCase());
    const other = await flow.createAndPublish(admin.accessToken, { eligible: [{ address: changed, tierPosition: 0 }] });
    expect(other.published.json()).toMatchObject({ code: 'cannot_publish', details: { problems: ['no_eligible_accounts'] } });
  });
});

describe('market data', () => {
  it('serves the campaign token card with CoinGecko attribution', async () => {
    const who = await onboardedParticipant();
    const { id } = await flow.createAndPublish(admin.accessToken, { eligible: [{ address: who.account.address, tierPosition: 0 }], tokenAddress: MINT });
    const res = await flow.api('GET', `/campaigns/${id}/market`, who.token);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({
      mint: MINT, coinId: 'bonk', name: 'Bonk', symbol: 'BONK', priceUsd: 0.00002, change24hPct: 1.7, marketCapUsd: 165_000_000,
      topPool: { dex: 'Orca', liquidityUsd: 180_000 }, sparkline7d: [1, 2, 3], source: 'coingecko',
      links: { coingecko: 'https://www.coingecko.com/en/coins/bonk', explorer: `https://solscan.io/token/${MINT}` },
    });
    expect(res.json().attributionUrl).toMatch(/^https:\/\/www\.coingecko\.com/);
  });

  it('serves the campaign token health card: rule-based checks over CoinGecko onchain data', async () => {
    const who = await onboardedParticipant();
    const { id } = await flow.createAndPublish(admin.accessToken, { eligible: [{ address: who.account.address, tierPosition: 0 }], tokenAddress: MINT });
    const res = await flow.api('GET', `/campaigns/${id}/health`, who.token);
    expect(res.statusCode, res.body).toBe(200);
    const card = res.json();
    expect(card).toMatchObject({ mint: MINT, symbol: 'BONK', gtScore: 54.5, gtVerified: true, holdersCount: 980_000, top10Pct: 38.2, source: 'coingecko' });
    const levels = Object.fromEntries(card.checks.map((c: { id: string; level: string }) => [c.id, c.level]));
    expect(levels).toMatchObject({ authorities: 'good', concentration: 'watch', liquidity: 'watch', age: 'good', activity: 'good', volatility: 'good', supply: 'good' });
    expect(levels.turnover).toBe('watch'); // 20M volume over 500K liquidity
    expect(card.risk).toBe('medium'); // three cautions, no red flag
    expect(card.checks[0].title.en).toBe('Contract authorities revoked');
    expect((await flow.api('GET', `/campaigns/${id}/health`)).statusCode).toBe(401);
  });

  it('lists trending long-tail tokens once each, without SOL or stablecoins', async () => {
    const who = await flow.newUser();
    const res = await flow.api('GET', '/market/trending', who.accessToken);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().tokens).toEqual([expect.objectContaining({ mint: OTHER, symbol: 'BEAT', dex: 'PumpSwap', liquidityUsd: 360_000 })]);
    expect((await flow.api('GET', '/market/trending')).statusCode).toBe(401);
  });

  it('lets the admin create a draft from CoinGecko and see top holders', async () => {
    const made = await flow.api('POST', '/admin/campaigns/from-coingecko', admin.accessToken, { coinId: 'bonk' });
    expect(made.statusCode, made.body).toBe(200);
    const draft = made.json();
    expect(draft).toMatchObject({ status: 'draft', tokenAddress: MINT, sponsor: 'Bonk', eligibility: 'holding', title: { en: 'Bonk (BONK) quiz' } });
    expect(draft.questions.length).toBeGreaterThanOrEqual(5);
    expect(draft.content[1].title.en).toBe('Key facts');

    expect((await flow.api('POST', '/admin/campaigns/from-coingecko', admin.accessToken, { coinId: 'nope' })).json()).toEqual({ code: 'coin_not_found' });
    expect((await flow.api('POST', '/admin/campaigns/from-coingecko', admin.accessToken, { coinId: 'bonk', mint: MINT })).statusCode).toBe(422);
    const user = await flow.newUser();
    expect((await flow.api('POST', '/admin/campaigns/from-coingecko', user.accessToken, { coinId: 'bonk' })).statusCode).toBe(403);

    const holders = await flow.api('GET', `/admin/market/holders/${MINT}`, admin.accessToken);
    expect(holders.json()).toMatchObject({ mint: MINT, holders: [{ rank: 1, valueUsd: 17_602_482.71 }], source: 'coingecko' });
  });

  it('lets the admin analyse a token by coin id or mint: market, health and holders', async () => {
    for (const query of ['bonk', MINT]) {
      const res = await flow.api('GET', `/admin/market/analysis/${query}`, admin.accessToken);
      expect(res.statusCode, res.body).toBe(200);
      expect(res.json()).toMatchObject({ market: { mint: MINT, symbol: 'BONK' }, health: { mint: MINT, risk: 'medium' }, holders: [{ rank: 1 }] });
    }
    expect((await flow.api('GET', '/admin/market/analysis/nope', admin.accessToken)).json()).toEqual({ code: 'coin_not_found' });
    expect((await flow.api('GET', '/admin/market/analysis/bonk', (await flow.newUser()).accessToken)).statusCode).toBe(403);
  });

  it('analyses a wallet through CoinGecko and matches it to live holding campaigns', async () => {
    const { id } = await flow.createAndPublish(admin.accessToken, { eligibility: 'holding', tiers, tokenAddress: MINT });
    const res = await flow.api('GET', `/admin/wallets/${TRADER_A}/analysis`, admin.accessToken);
    expect(res.statusCode, res.body).toBe(200);
    const w = res.json();
    expect(w).toMatchObject({ address: TRADER_A, totalValueUsd: 12_500, holdingsCount: 3, source: 'coingecko' });
    expect(w.holdings.map((h: { symbol: string }) => h.symbol)).toEqual(['SOL', 'Bonk', 'BEAT']);
    expect(w.pnl).toMatchObject({ realizedUsd: 1_200, unrealizedUsd: -300 });
    expect(w.activity).toMatchObject({ sampled: 12, trades24h: 12, buys: 6, sells: 6, volumeUsd: 2_400 });
    expect(w.activity.recent[0]).toMatchObject({ kind: 'buy', from: 'SOL', to: 'Bonk', dex: 'orca' });
    expect(w.segments).toEqual(['mid_size', 'active_trader', 'concentrated', 'in_profit']); // SOL is 80% of it
    // $2,000 of BONK reaches the $1,000 Whale tier
    expect(w.campaigns).toContainEqual({ id, title: expect.anything(), valueUsd: '2000.000000', tier: 'Whale', rewardPerUser: '20.000000' });

    const empty = (await flow.api('GET', '/admin/wallets/51yZyDSnec4xnUv7XLRVYcDyV4x3wUtzrDcRaYbmQU5j/analysis', admin.accessToken)).json();
    expect(empty).toMatchObject({ totalValueUsd: 0, holdings: [], segments: ['small', 'dormant', 'in_profit'] });
    expect(empty.campaigns.find((c: { id: number }) => c.id === id)).toMatchObject({ valueUsd: '0.000000', tier: null });

    expect((await flow.api('GET', '/admin/wallets/not-a-wallet/analysis', admin.accessToken)).json()).toEqual({ code: 'invalid_wallet' });
    expect((await flow.api('GET', `/admin/wallets/${TRADER_A}/analysis`, (await flow.newUser()).accessToken)).statusCode).toBe(403);
  });

  it('lists wallets trading the trending pools, one entry per wallet', async () => {
    const res = await flow.api('GET', '/admin/market/active-wallets', admin.accessToken);
    expect(res.statusCode, res.body).toBe(200);
    const { wallets } = res.json();
    // the one trending long-tail token (SOL's pool is skipped), its latest trades, each trader once
    expect(wallets.map((w: { address: string }) => w.address)).toContain(TRADER_A);
    // the bot is read and left out: enough people were found
    expect(wallets.map((w: { address: string }) => w.address)).not.toContain(BOT);
    expect(new Set(wallets.map((w: { address: string }) => w.address)).size).toBe(wallets.length);
    expect(wallets[0]).toMatchObject({ kind: 'buy', symbol: 'BEAT', dex: 'PumpSwap', volumeUsd: 150 });
  });
});
