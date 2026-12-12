import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { AnalyticsOverview, DataPage, JobList, JobRun, PersonActivity, PersonDetail } from '@finscope/contracts';
import { Pool as PgPool } from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { JobRunner } from '../src/modules/analytics/application/data/job-runner.js';
import { CHAT_MODEL, type ChatModel } from '../src/modules/analytics/ports/chat-model.js';
import { MARKET_DATA, ONCHAIN_DATA, type MarketData, type OnchainData } from '../src/modules/market/index.js';
import { POOL } from '../src/shared/db/tokens.js';
import { DomainError } from '../src/shared/kernel/domain-error.js';
import { createFlow } from './flow.js';
import { buildApp } from './support.js';
import { newWallet, type TestWallet } from './wallet.js';

// ---------- a small Solana world, as CoinGecko would describe it ----------

const SOL = 'So11111111111111111111111111111111111111112';
const NATIVE = '11111111111111111111111111111111';
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN';
const BONK = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const addr = () => newWallet().address;
const MEME = addr();
const FROG = addr();
const SPAMT = addr();
const CEX = addr();
const POOL_ADDRESS = addr();
const [T1, T2, H1, BOT, MM, EXCH, HAND] = Array.from({ length: 7 }, addr) as [string, string, string, string, string, string, string];

const DAY = 86_400_000;
const midnight = Math.floor(Date.now() / DAY) * DAY;
/** `n` days ago at `hour` UTC */
const at = (n: number, hour = 10) => new Date(midnight - n * DAY + hour * 3_600_000).toISOString();

interface Trade { id: string; txHash: string; at: string; trader: string; kind: 'buy' | 'sell'; fromMint: string; toMint: string; fromAmount: string; toAmount: string; volumeUsd: number | null; poolAddress: string | null; dex: string | null }
interface Transfer { id: string; txHash: string; at: string; direction: 'in' | 'out'; mint: string; amount: string; counterparty: string | null; name: string; symbol: string; decimals: number | null }
const trade = (wallet: string, id: string, when: string, fromMint: string, toMint: string, volumeUsd: number | null, dex: string, amounts: [string, string] = ['1', '1']): Trade => ({
  id: `solana_${id}`, txHash: `tx-${id}`, at: when, trader: wallet, kind: 'buy', fromMint, toMint, fromAmount: amounts[0], toAmount: amounts[1], volumeUsd, poolAddress: POOL_ADDRESS, dex,
});
const transfer = (id: string, when: string, direction: 'in' | 'out', mint: string, amount: string, symbol: string, txHash = `tx-${id}`, counterparty: string | null = CEX): Transfer => ({
  id: `solana_${id}`, txHash, at: when, direction, mint, amount, counterparty, name: symbol, symbol, decimals: 6,
});

/** set per test: the app user's wallet (proven through the real wallet flow) */
let WA = '';
const trades = new Map<string, Trade[]>();
const transfers = new Map<string, Transfer[]>();
const tradePages: { wallet: string; from: string; to: string }[] = [];
let gate: Promise<void> | null = null;

function page<T extends { at: string }>(items: T[], window: { from: Date; to: Date }, cursor: string | null, size: number) {
  const inside = items.filter((i) => i.at >= window.from.toISOString() && i.at <= window.to.toISOString()).sort((a, b) => b.at.localeCompare(a.at));
  const start = cursor ? Number(cursor) : 0;
  return { items: inside.slice(start, start + size), nextCursor: start + size < inside.length ? String(start + size) : null };
}

const holdingsOf = (wallet: string) => (wallet === WA ? [
  { mint: NATIVE, native: true, name: 'Solana', symbol: 'SOL', coinId: 'solana', balance: '10', priceUsd: 150, valueUsd: 1500, change24hPct: 1, liquidityUsd: 1e10 },
  { mint: USDC, native: false, name: 'USD Coin', symbol: 'USDC', coinId: 'usd-coin', balance: '500', priceUsd: 1, valueUsd: 500, change24hPct: 0, liquidityUsd: 1e8 },
  { mint: MEME, native: false, name: 'Meme', symbol: 'MEME', coinId: null, balance: '1000000', priceUsd: 0.0003, valueUsd: 300, change24hPct: 5, liquidityUsd: 50_000 },
  { mint: JUP, native: false, name: 'Jupiter', symbol: 'JUP', coinId: 'jupiter-exchange-solana', balance: '1000', priceUsd: 0.5, valueUsd: 500, change24hPct: 1, liquidityUsd: 3_000_000 },
  { mint: SPAMT, native: false, name: 'Free Claim', symbol: 'CLAIM', coinId: null, balance: '1000000', priceUsd: null, valueUsd: null, change24hPct: null, liquidityUsd: null },
] : wallet === T1 ? [
  { mint: FROG, native: false, name: 'Frog Wizard', symbol: 'FROG', coinId: null, balance: '5000', priceUsd: 0.01, valueUsd: 50, change24hPct: 0, liquidityUsd: 20_000 },
] : []);

const TOKENS = [
  { mint: SOL, name: 'Wrapped SOL', symbol: 'SOL', decimals: 9, imageUrl: null, coinId: 'wrapped-solana', priceUsd: 150, fdvUsd: null, marketCapUsd: 8e10, volume24hUsd: null, liquidityUsd: 1e10 },
  { mint: USDC, name: 'USD Coin', symbol: 'USDC', decimals: 6, imageUrl: null, coinId: 'usd-coin', priceUsd: 1, fdvUsd: null, marketCapUsd: 7e10, volume24hUsd: null, liquidityUsd: 1e8 },
  { mint: MEME, name: 'Meme', symbol: 'MEME', decimals: 6, imageUrl: null, coinId: null, priceUsd: 0.0003, fdvUsd: null, marketCapUsd: null, volume24hUsd: null, liquidityUsd: 50_000 },
  { mint: JUP, name: 'Jupiter', symbol: 'JUP', decimals: 6, imageUrl: null, coinId: 'jupiter-exchange-solana', priceUsd: 0.5, fdvUsd: null, marketCapUsd: 6e8, volume24hUsd: null, liquidityUsd: 3_000_000 },
  { mint: FROG, name: 'Frog Wizard', symbol: 'FROG', decimals: 6, imageUrl: null, coinId: null, priceUsd: 0.01, fdvUsd: null, marketCapUsd: null, volume24hUsd: null, liquidityUsd: 20_000 },
];
const INFO_CATEGORIES: Record<string, string[]> = { [MEME]: ['Pump Fun'], [JUP]: [], [FROG]: [], [USDC]: [], [SOL]: [] };

const info = (mint: string) => ({
  mint, description: mint === FROG ? 'A frog that casts spells. Community token.' : '', categories: INFO_CATEGORIES[mint] ?? [], websites: [], twitter: null, imageUrl: null,
  holdersCount: null, top10Pct: null, gtScore: 55.5, gtScoreDetails: null, gtVerified: false, mintAuthority: null, freezeAuthority: null, honeypot: null, developerHoldingPct: null,
});
const coin = (id: string) => (id === 'jupiter-exchange-solana' ? { categories: ['Decentralized Exchange (DEX)', 'Solana Ecosystem'], description: { en: 'Jupiter', tr: '' } } : null);

const onchain: OnchainData = {
  walletTradesPage: async (wallet, window, cursor) => {
    if (gate) await gate;
    tradePages.push({ wallet, from: window.from.toISOString(), to: window.to.toISOString() });
    return page(trades.get(wallet) ?? [], window, cursor, wallet === H1 ? 300 : 2);
  },
  walletTransfersPage: async (wallet, window, cursor) => page(transfers.get(wallet) ?? [], window, cursor, 2),
  walletPnlPage: async (wallet, n) => (wallet === WA && n === 1 ? {
    realizedUsd: 15, unrealizedUsd: 40, tokensTraded: 2, tokens: [
      { mint: MEME, name: 'Meme', symbol: 'MEME', realizedUsd: 20, unrealizedUsd: 30, buys: 2, sells: 0, boughtUsd: 150, soldUsd: 0 },
      { mint: JUP, name: 'Jupiter', symbol: 'JUP', realizedUsd: -5, unrealizedUsd: 10, buys: 1, sells: 0, boughtUsd: 300, soldUsd: 0 },
    ],
  } : null),
  walletHoldingsPage: async (wallet, n) => (n === 1 ? { totalValueUsd: 0, holdingsCount: holdingsOf(wallet).length, holdings: holdingsOf(wallet) } : null),
  tokensMulti: async (mints) => TOKENS.filter((t) => mints.includes(t.mint)),
  tokenInfo: async (mint) => info(mint) as Awaited<ReturnType<OnchainData['tokenInfo']>>,
  coin: async (id) => coin(id) as Awaited<ReturnType<OnchainData['coin']>>,
  topHolders: async (mint) => (mint === BONK ? [
    { rank: 1, address: EXCH, label: 'Binance Hot Wallet', amount: '1', percentage: 1, valueUsd: 1 },
    { rank: 2, address: H1, label: null, amount: '1', percentage: 1, valueUsd: 1 },
  ] : []),
  topTraders: async (mint) => (mint === JUP ? [
    { address: MM, label: null, type: null, buys: 50_000, sells: 60_000, realizedUsd: 1, boughtUsd: 1, soldUsd: 1 },
    { address: T2, label: null, type: null, buys: 5, sells: 3, realizedUsd: 1, boughtUsd: 1, soldUsd: 1 },
  ] : []),
};

const unavailable = (): never => {
  throw new DomainError('unavailable', 'market_unavailable');
};
const market = {
  trendingPools: async () => [{
    address: POOL_ADDRESS, name: 'FROG / SOL', dex: 'Raydium', liquidityUsd: 20_000, volume24hUsd: 1, change24hPct: 1, priceUsd: 0.01, createdAt: null, trades24h: null,
    baseMint: FROG, baseToken: { mint: FROG, name: 'Frog Wizard', symbol: 'FROG', imageUrl: null, coinId: null },
  }],
  poolTrades: async () => [
    { ...trade(BOT, 'p1', new Date(Date.now() - 60_000).toISOString(), SOL, FROG, 50, 'raydium') },
    { ...trade(T1, 'p2', new Date(Date.now() - 120_000).toISOString(), SOL, FROG, 50, 'raydium') },
  ],
  walletTrades: async (wallet: string) => (wallet === BOT
    ? Array.from({ length: 100 }, (_, i) => trade(BOT, `b${i}`, new Date(Date.now() - i * 30_000).toISOString(), SOL, FROG, 5, 'raydium'))
    : (trades.get(wallet) ?? [])),
  newPools: async () => [],
  tokenPrices: async () => new Map(),
  token: unavailable, tokenInfo: unavailable, tokenPools: async () => [], topHolders: async () => [], poolPrices7d: async () => [], coin: unavailable,
  walletBalances: async () => null, walletPnl: async () => null,
} as unknown as MarketData;

const asked: string[] = [];
const chat: ChatModel = {
  json: async (_system, user) => {
    const { tokens } = JSON.parse(user) as { tokens: { mint: string; description: string }[] };
    asked.push(...tokens.map((t) => t.mint));
    return { labels: tokens.map((t) => ({ mint: t.mint, category: t.description.includes('frog') ? 'meme' : 'not-a-category' })) };
  },
};

// ---------- the app ----------

const ADMIN_PASSWORD = 'correct horse battery staple';
const JURY_PASSWORD = 'judges see everything, change nothing';
let app: NestFastifyApplication;
let db: PgPool;
const flow = createFlow(() => app, 'an');
let admin: string;
let jury: string;
let userA: Awaited<ReturnType<typeof flow.participant>>;
let userB: Awaited<ReturnType<typeof flow.newUser>>;

const login = async (password: string) =>
  (await app.inject({ method: 'POST', url: '/auth/admin', payload: { password }, headers: { 'x-forwarded-for': `10.9.0.${Math.floor(Math.random() * 200)}` } })).json().accessToken as string;
const get = (url: string, token = admin) => flow.api('GET', url, token);
const personOf = async (where: string, value: unknown) => (await db.query(`select id from core.analytics_people where ${where} = $1`, [value])).rows[0]?.id as string | undefined;
const metricsOf = async (personId: string | number) => (await db.query('select * from core.analytics_person_metrics where person_id = $1', [personId])).rows[0];

beforeAll(async () => {
  app = await buildApp(inject('databaseUrl'), { ADMIN_PASSWORD, ADMIN_EMAILS: 'admin@example.com', JURY_PASSWORD, ANALYTICS_TRACKED_TARGET: '3' },
    [[ONCHAIN_DATA, onchain], [MARKET_DATA, market], [CHAT_MODEL, chat]]);
  db = app.get<PgPool>(POOL);
  await db.query(`truncate core.analytics_people, core.analytics_wallets, core.analytics_tokens, core.analytics_trades, core.analytics_transfers,
    core.analytics_holdings, core.analytics_token_pnl, core.analytics_token_days, core.analytics_activity_days, core.analytics_person_metrics,
    core.analytics_job_runs`);
  admin = await login(ADMIN_PASSWORD);
  jury = await login(JURY_PASSWORD);
  userA = await flow.participant();
  userB = await flow.newUser();
  WA = userA.account.address;
  trades.set(WA, [
    trade(WA, 'a1', at(2, 10), SOL, MEME, 100, 'raydium', ['1.5', '333333.3333']),
    trade(WA, 'a2', at(2, 11), SOL, JUP, 300, 'orca', ['2', '600']),
    trade(WA, 'a3', at(40, 10), USDC, MEME, 50, 'raydium', ['50', '166666']),
  ]);
  transfers.set(WA, [
    transfer('f1', at(2, 10), 'out', NATIVE, '1.5', 'SOL', 'tx-a1'), // the swap's own SOL leg
    transfer('f2', at(5, 9), 'in', USDC, '1000', 'USDC'),
    transfer('f3', at(6, 9), 'in', SPAMT, '1000000', 'CLAIM', 'tx-f3', addr()),
    transfer('f4', at(7, 9), 'in', NATIVE, '0.000005', 'SOL', 'tx-f4', addr()), // dust
  ]);
  trades.set(T1, [trade(T1, 't1', at(1, 12), SOL, FROG, 50, 'raydium', ['0.33', '5000'])]);
  trades.set(T2, [trade(T2, 't2', at(3, 12), SOL, JUP, 20, 'meteora')]);
  trades.set(H1, Array.from({ length: 120 }, (_, i) => trade(H1, `h${i}`, new Date(midnight - DAY + i * 600_000).toISOString(), SOL, BONK, 3, 'orca')));
});
afterAll(() => app.close());

describe('analytics data: jobs', () => {
  it('lists the jobs, the nightly run first, with no schedule in tests', async () => {
    const res = await get('/admin/analytics/jobs');
    expect(res.statusCode, res.body).toBe(200);
    const list = JobList.parse(res.json());
    expect(list.jobs.map((j) => j.key)).toEqual(['daily', 'sync-owners', 'discover', 'sync-wallets', 'tokens', 'ai-tokens', 'snapshot', 'metrics', 'profiles', 'leaderboards', 'tasks']);
    expect(list.jobs.every((j) => j.title && j.about)).toBe(true);
    expect(list).toMatchObject({ running: null, nextDailyAt: null });
  });

  it('runs the nightly order in the background, one job at a time, each step recorded', async () => {
    let open!: () => void;
    gate = new Promise((resolve) => (open = resolve));
    const started = await flow.api('POST', '/admin/analytics/jobs/daily/run', admin);
    expect(started.statusCode, started.body).toBe(200);
    expect(JobRun.parse(started.json())).toMatchObject({ key: 'daily', trigger: 'manual', status: 'running' });

    // one at a time, in this process and through the lock
    expect((await flow.api('POST', '/admin/analytics/jobs/metrics/run', admin)).json()).toEqual({ code: 'job_running' });
    expect((await flow.api('POST', '/admin/analytics/jobs/metrics/run', admin)).statusCode).toBe(409);
    expect((await get('/admin/analytics/jobs')).json().running).toBe('daily');
    expect((await flow.api('POST', '/admin/analytics/jobs/nope/run', admin)).statusCode).toBe(404);

    open();
    gate = null;
    const runner = app.get(JobRunner);
    let list = await runner.list();
    for (let i = 0; i < 300 && list.running; i++) {
      await new Promise((r) => setTimeout(r, 100));
      list = await runner.list();
    }
    const daily = list.jobs.find((j) => j.key === 'daily')!.lastRun!;
    expect(daily.status, daily.log).toBe('ok');
    expect(daily.stats['steps']).toEqual(expect.arrayContaining([
      expect.objectContaining({ key: 'sync-owners', status: 'ok' }), expect.objectContaining({ key: 'metrics', status: 'ok' }),
      // the segments half feeds the app right after the metrics
      expect.objectContaining({ key: 'profiles', status: 'ok' }), expect.objectContaining({ key: 'leaderboards', status: 'ok' }),
    ]));
    expect(daily.log).toContain('— Rebuild metrics');
    for (const key of ['sync-owners', 'discover', 'sync-wallets', 'tokens', 'ai-tokens', 'snapshot', 'metrics']) {
      expect(list.jobs.find((j) => j.key === key)!.lastRun, key).toMatchObject({ status: 'ok', trigger: 'manual' });
    }
  });

  it('mirrored app accounts as people, with their proven wallets; an account with no wallet too', async () => {
    const a = await personOf('user_id', userA.user.id);
    const b = await personOf('user_id', userB.user.id);
    expect(a && b).toBeTruthy();
    expect((await db.query('select person_id from core.analytics_wallets where address = $1', [WA])).rows[0].person_id).toBe(a);
    expect(await metricsOf(b!)).toMatchObject({ wallet_count: 0, portfolio_usd: '0.00', tx_count: 0, size_band: 'shrimp' });
  });

  it('found tracked people that look like people: active traders, top traders, top holders', async () => {
    const tracked = (await db.query(`select p.label, p.source, w.address, w.sync_status from core.analytics_people p
      join core.analytics_wallets w on w.person_id = p.id where p.kind = 'tracked' order by p.id`)).rows;
    expect(tracked).toEqual([
      { label: 'FROG active trader', source: 'active_trader', address: T1, sync_status: 'ok' },
      { label: 'JUP top trader', source: 'top_trader', address: T2, sync_status: 'ok' },
      { label: 'BONK top holder', source: 'top_holder', address: H1, sync_status: 'skipped_bot' },
    ]);
    // the bot is not measured: no metrics row, so not in the population
    expect(await metricsOf((await personOf('label', 'BONK top holder'))!)).toBeUndefined();
    expect(await metricsOf((await personOf('label', 'FROG active trader'))!)).toMatchObject({ tx_count: 1, top_protocol: 'raydium' });
  });

  it('synced a year of history in 30-day windows, paged, without swap legs or dust; then only what is new', async () => {
    const stored = (await db.query('select id from core.analytics_trades where wallet = $1 order by at', [WA])).rows.map((r) => r.id);
    expect(stored).toEqual(['solana_a3', 'solana_a1', 'solana_a2']);
    const kept = (await db.query('select id, value_usd from core.analytics_transfers where wallet = $1 order by at', [WA])).rows;
    expect(kept).toEqual([{ id: 'solana_f3', value_usd: null }, { id: 'solana_f2', value_usd: '1000.000000' }]);
    const first = tradePages.filter((p) => p.wallet === WA);
    expect(new Set(first.map((p) => p.from)).size).toBe(13);

    tradePages.length = 0;
    const run = await app.get(JobRunner).run('sync-wallets', 'manual');
    expect(run.status, run.log).toBe('ok');
    const again = tradePages.filter((p) => p.wallet === WA);
    expect(again).toHaveLength(1);
    const { rows: [w] } = await db.query('select synced_until from core.analytics_wallets where address = $1', [WA]);
    expect(Date.now() - new Date(again[0]!.from).getTime()).toBeLessThan(2 * 3_600_000);
    expect(new Date(again[0]!.from).getTime()).toBeLessThanOrEqual(new Date(w.synced_until).getTime());
    expect(Number((await db.query('select count(*) from core.analytics_trades where wallet = $1', [WA])).rows[0].count)).toBe(3);
  });

  it('refreshed tokens: prices, spam by rule, CoinGecko categories mapped, the rest labelled by AI', async () => {
    const tokens = Object.fromEntries((await db.query('select mint, category, category_source, is_spam, is_stable, categories from core.analytics_tokens')).rows.map((r) => [r.mint, r]));
    expect(tokens[MEME]).toMatchObject({ category: 'meme', category_source: 'coingecko', is_spam: false, categories: ['Pump Fun'] });
    expect(tokens[JUP]).toMatchObject({ category: 'defi', categories: ['Decentralized Exchange (DEX)', 'Solana Ecosystem'] });
    expect(tokens[USDC]).toMatchObject({ category: 'stablecoin', is_stable: true });
    expect(tokens[SOL]).toMatchObject({ category: 'l1', is_spam: false });
    expect(tokens[NATIVE]).toMatchObject({ category: 'l1', is_spam: false });
    expect(tokens[SPAMT]).toMatchObject({ is_spam: true, category: null });
    expect(tokens[FROG]).toMatchObject({ category: 'meme', category_source: 'ai' });
    expect(asked).toEqual([FROG]);
  });

  it('measured the app account exactly', async () => {
    const m = await metricsOf((await personOf('user_id', userA.user.id))!);
    expect(m).toMatchObject({
      portfolio_usd: '2800.00', dry_powder_usd: '2000.00', buying_power_usd: '2500.00', size_band: 'fish', holdings_stablecoin_usd: '500.00',
      holdings_staking_usd: '0.00', holdings_longtail_usd: '300.00', holdings_idle_usd: '2000.00', distinct_tokens_held: 4,
      total_volume_usd: '1450.00', volume_usd365d: '1450.00', tx_count: 5, active_months: new Set([at(2), at(5), at(6), at(40)].map((d) => d.slice(0, 7))).size, max_trades_per_day: 2, inactive_days: 2,
      realized_pnl_usd: '15.00', unrealized_pnl_usd: '40.00', net_pnl_usd: '55.00', tokens_traded: 2, win_rate_pct: '0.5000',
      wallet_count: 1, top_category: 'defi', top_protocol: 'orca', usd_coverage_pct: '1.0000',
      score_recency: '1.0000', score_defi_native: '0.6667', score_degen: '0.3333', score_airdrop_farmer: '0.5000', score_bot: '0.0200', score_low_value_activity: '0.0000',
    });
    expect(m.profile).toMatchObject({ version: 1, categoryTraded: { defi: 300, meme: 150 }, categoryHeld: { l1: 1500, stablecoin: 500, defi: 500, meme: 300 } });
    const days = (await db.query(`select tx_type, protocol, sum(tx_count)::int as n from core.analytics_activity_days where person_id = $1 group by 1, 2 order by 1, 2`, [m.person_id])).rows;
    expect(days).toEqual([{ tx_type: 'swap', protocol: 'orca', n: 1 }, { tx_type: 'swap', protocol: 'raydium', n: 2 }, { tx_type: 'transfer', protocol: '', n: 2 }]);
    const meme = (await db.query(`select sum(buy_count)::int as buys, sum(bought_usd)::float8 as bought, sum(inflow_usd)::float8 as inflow from core.analytics_token_days where person_id = $1 and mint = $2`, [m.person_id, MEME])).rows[0];
    expect(meme).toEqual({ buys: 2, bought: 150, inflow: 150 });
  });
});

describe('analytics data: console', () => {
  it('gives the overview', async () => {
    const res = await get('/admin/analytics/overview');
    expect(res.statusCode, res.body).toBe(200);
    const o = AnalyticsOverview.parse(res.json());
    expect(o.counts).toMatchObject({ trackedPeople: 3, trades: 3 + 1 + 1, transfers: 2 });
    expect(o.counts.appUsers).toBeGreaterThanOrEqual(2);
    expect(o.freshness).toMatchObject({ pricedTradesPct: 1, tokensSpam: 1 });
    expect(o.freshness.lastSnapshot).toBe(new Date().toISOString().slice(0, 10));
    expect(o.syncStatus).toContainEqual({ status: 'skipped_bot', wallets: 1 });
    expect(o.charts.protocols.map((p) => p.key)).toEqual(expect.arrayContaining(['raydium', 'orca', 'meteora']));
    expect(o.charts.categories).toContainEqual({ key: 'l1', valueUsd: 1500 });
    expect(o.charts.dailyTrades.reduce((s, d) => s + d.trades, 0)).toBe(5);
  });

  it('browses tables with search and paging', async () => {
    const tokens = DataPage.parse((await get(`/admin/analytics/data/tokens?q=meme`)).json());
    expect(tokens.rows.map((r) => r['symbol'])).toEqual(['MEME']);
    expect(tokens.rows[0]).toMatchObject({ category: 'meme', isSpam: false, priceUsd: 0.0003, liquidityUsd: 50_000 });
    const wallets = DataPage.parse((await get(`/admin/analytics/data/wallets?q=${WA}`)).json());
    expect(wallets).toMatchObject({ total: 1, rows: [{ address: WA, syncStatus: 'ok', trades: 3, transfers: 2 }] });
    for (const name of ['people', 'trades', 'transfers', 'holdings']) {
      const res = await get(`/admin/analytics/data/${name}?page=1`);
      expect(res.statusCode, name).toBe(200);
      expect(DataPage.parse(res.json()).total, name).toBeGreaterThan(0);
    }
    expect((await get('/admin/analytics/data/users')).statusCode).toBe(404);
  });

  it('shows one person in full and their activity', async () => {
    const id = Number(await personOf('user_id', userA.user.id));
    const res = await get(`/admin/analytics/people/${id}`);
    expect(res.statusCode, res.body).toBe(200);
    const p = PersonDetail.parse(res.json());
    expect(p.person).toMatchObject({ personId: id, kind: 'app', userId: userA.user.id, source: 'app', wallets: [WA] });
    expect(p.metrics).toMatchObject({ portfolio_usd: 2800, size_band: 'fish', kind: 'app', top_category: 'defi', last_seen: at(2).slice(0, 10), volume_usd_365d: 1450 });
    expect(p.metrics).not.toHaveProperty('volume_usd365d'); // named as the catalog key
    expect(p.scores.map((s) => s.key)).toEqual(['score_holder', 'score_trader', 'score_recency', 'score_defi_native', 'score_degen', 'score_airdrop_farmer', 'score_low_value_activity', 'score_bot']);
    expect(p.scores.find((s) => s.key === 'score_degen')).toMatchObject({ value: 0.3333, label: 'Degen' });
    expect(p.wallets).toEqual([expect.objectContaining({ address: WA, syncStatus: 'ok', syncError: null })]);
    expect(p.history).toEqual([{ day: new Date().toISOString().slice(0, 10), valueUsd: 2800 }]);
    expect(p.allocation[0]).toEqual({ category: 'l1', valueUsd: 1500 });
    expect(p.categories.find((c) => c.category === 'meme')).toMatchObject({ distinctBought: 1, distinctHeld: 1, boughtUsd: 150, heldUsd: 300, buyCount: 2 });
    expect(p.txTypes.map((t) => [t.key, t.txCount])).toEqual([['swap', 3], ['transfer', 2]]);
    expect(p.protocols[0]).toMatchObject({ key: 'orca', txCount: 1, volumeUsd: 300, txCount365d: 1 });
    expect(p.holdings).toHaveLength(5);
    expect(p.holdings.find((h) => h.mint === SPAMT)).toMatchObject({ isSpam: true, valueUsd: null });
    expect(p.pnl.map((x) => x.symbol)).toEqual(['MEME', 'JUP']);
    expect(p.counterparties.find((c) => c.address === CEX)).toMatchObject({ transfers: 1, valueUsd: 1000 });

    const act = PersonActivity.parse((await get(`/admin/analytics/people/${id}/activity`)).json());
    expect(act.total).toBe(5);
    expect(act.rows.map((r) => r.type)).toEqual(['swap', 'swap', 'transfer', 'transfer', 'swap']);
    expect(act.rows[0]).toMatchObject({ summary: 'Swapped 2 SOL for 600 JUP', protocol: 'orca', valueUsd: 300, txHash: 'tx-a2' });
    expect(act.rows[2]!.summary).toBe(`Received 1,000 USDC from ${CEX.slice(0, 4)}…${CEX.slice(-4)}`);
    const swaps = PersonActivity.parse((await get(`/admin/analytics/people/${id}/activity?type=swap&page=1`)).json());
    expect(swaps.total).toBe(3);
    expect((await get('/admin/analytics/people/999999999')).json()).toEqual({ code: 'person_not_found' });
  });

  it('hand-corrects a token, and the next refresh keeps the correction', async () => {
    const res = await flow.api('PATCH', `/admin/analytics/tokens/${FROG}`, admin, { category: 'ai', isSpam: true });
    expect(res.statusCode, res.body).toBe(200);
    expect(DataPage.parse(res.json()).rows[0]).toMatchObject({ mint: FROG, category: 'ai', categorySource: 'manual', isSpam: true, spamSource: 'manual' });
    expect((await flow.api('PATCH', `/admin/analytics/tokens/${FROG}`, admin, { category: 'moon' })).json()).toEqual({ code: 'invalid_category' });
    expect((await flow.api('PATCH', `/admin/analytics/tokens/${addr()}`, admin, { isSpam: false })).statusCode).toBe(404);

    expect((await app.get(JobRunner).run('tokens', 'manual')).status).toBe('ok');
    expect((await db.query('select category, category_source, is_spam from core.analytics_tokens where mint = $1', [FROG])).rows[0])
      .toEqual({ category: 'ai', category_source: 'manual', is_spam: true });
  });

  it('tracks wallets by hand and from CoinGecko; an account that proves a tracked wallet takes it over', async () => {
    const res = await flow.api('POST', '/admin/analytics/people/track', admin, { addresses: [HAND, HAND, 'not-a-solana-address-at-all-0000000000'], label: 'Friends' });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({ added: 1, skipped: 2 });
    expect((await flow.api('POST', '/admin/analytics/people/track', admin, { source: 'top_traders', mint: JUP, limit: 5 })).json()).toEqual({ added: 0, skipped: 1 });

    // a tracked wallet proven by a new account moves to it, with its history
    const wallet: TestWallet = newWallet();
    await flow.api('POST', '/admin/analytics/people/track', admin, { addresses: [wallet.address] });
    trades.set(wallet.address, [trade(wallet.address, 'c1', at(1), SOL, MEME, 10, 'orca')]);
    expect((await app.get(JobRunner).run('sync-wallets', 'manual')).status).toBe('ok');
    const session = await flow.newUser();
    const challenge = (await flow.api('POST', '/wallets/nonce', session.accessToken, { address: wallet.address })).json();
    await flow.api('POST', '/wallets/verify', session.accessToken, { nonce: challenge.nonce, signature: await wallet.signMessage({ message: challenge.message }) });
    const run = await app.get(JobRunner).run('sync-owners', 'manual');
    expect(run.stats).toMatchObject({ moved: 1 });
    const owner = await personOf('user_id', session.user.id);
    expect((await db.query('select person_id from core.analytics_trades where wallet = $1', [wallet.address])).rows).toEqual([{ person_id: owner }]);
    expect((await db.query(`select count(*)::int as n from core.analytics_people where kind = 'tracked' and label = 'Added by hand'`)).rows[0].n).toBe(0);
  });

  it('lets the jury read everything here and change nothing', async () => {
    const id = Number(await personOf('user_id', userA.user.id));
    for (const url of ['/admin/analytics/overview', '/admin/analytics/jobs', '/admin/analytics/data/tokens', `/admin/analytics/people/${id}`, `/admin/analytics/people/${id}/activity`]) {
      expect((await get(url, jury)).statusCode, url).toBe(200);
    }
    for (const [method, url, body] of [
      ['POST', '/admin/analytics/jobs/metrics/run', undefined], ['POST', '/admin/analytics/people/track', { addresses: [addr()] }],
      ['PATCH', `/admin/analytics/tokens/${MEME}`, { isSpam: true }],
    ] as const) {
      const res = await flow.api(method, url, jury, body);
      expect([res.statusCode, res.json()], url).toEqual([403, { code: 'read_only' }]);
    }
    // and a signed-in non-admin gets nothing
    expect((await get('/admin/analytics/overview', userB.accessToken)).statusCode).toBe(403);
  });
});
