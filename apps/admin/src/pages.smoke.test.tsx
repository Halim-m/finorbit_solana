// @vitest-environment jsdom
// Every page rendered against contract-shaped answers (full, then empty), as an admin and as the jury: a page that
// throws, or shows the jury a write, fails here before a judge sees it.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { useDebounced } from './lib/hooks';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const MINT = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const W1 = '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM';
const TX = '5h3kQ9yTSmv2a6pW1n3LkJmZ1sT6YrUu8VbQe7xNcRdF4gHjKpLmNoPqRsTuVwXyZaBcDeFgHiJkLmNoPqRsTuVw';
const rule = { op: 'and', rules: [{ metric: 'portfolio_usd', cmp: '>=', value: 1000 }] };
const days = (n: number) => Array.from({ length: n }, (_, i) => new Date(Date.UTC(2026, 8, 1) + i * 864e5).toISOString().slice(0, 10));

const metric = (key: string, label: string, group: string, type: string, extra: Record<string, unknown> = {}) => ({
  key, label, group, type, desc: `${label}.`, family: null, windowed: false, firstable: false, asOf: false, ...extra,
});
const catalog = {
  metrics: [
    metric('portfolio_usd', 'Portfolio ($)', 'Portfolio', 'usd', { asOf: true }),
    metric('volume_usd_365d', 'Volume, 365 days ($)', 'Activity', 'usd'),
    metric('total_volume_usd', 'Volume ($)', 'Activity', 'usd', { windowed: true }),
    metric('tx_count', 'Transactions', 'Activity', 'count', { windowed: true, firstable: true }),
    metric('net_pnl_usd', 'Net PnL ($)', 'Trading', 'usd'),
    metric('win_rate_pct', 'Win rate', 'Trading', 'pct'),
    metric('size_band', 'Size band', 'Identity', 'enum', { values: ['shrimp', 'fish', 'dolphin', 'whale'] }),
    metric('top_category', 'Top category', 'Identity', 'enum'),
    metric('last_seen', 'Last seen', 'Activity', 'date', { windowed: true }),
    metric('score_degen', 'Degen', 'Scores', 'score'),
    metric('category.bought_usd', 'Bought ($)', 'Categories', 'usd', { family: 'category', windowed: true }),
    metric('category.buy_count', 'Buys', 'Categories', 'count', { family: 'category', windowed: true, firstable: true }),
    metric('token.held_usd', 'Held ($)', 'Tokens', 'usd', { family: 'token', asOf: true }),
    metric('protocol.volume_usd', 'DEX volume ($)', 'DEXes', 'usd', { family: 'protocol', windowed: true }),
  ],
  ops: { usd: ['=', '!=', '>', '>=', '<', '<='], count: ['>=', '<='], pct: ['>=', '<='], score: ['>=', '<='], enum: ['=', '!=', 'in', 'not_in'], date: ['before', 'after'] },
  categories: [{ key: 'meme', label: 'Meme' }, { key: 'defi', label: 'DeFi' }, { key: 'stablecoin', label: 'Stablecoins' }],
  txTypes: ['swap', 'transfer'],
  protocols: ['raydium', 'orca', 'meteora'],
  sizeBands: ['shrimp', 'fish', 'dolphin', 'whale'],
};
const person = (id: number) => ({
  personId: id, kind: id % 2 ? 'app' : 'tracked', userId: id % 2 ? 100 + id : null, label: id % 2 ? `player${id}` : 'JUP top holder', source: id % 2 ? 'app' : 'top_holder', wallets: [W1],
  values: { portfolio_usd: 1234.5, volume_usd_365d: 99000, tx_count: 42, net_pnl_usd: -12, size_band: 'fish', top_category: 'meme', last_seen: '2026-12-01' },
});
const stat = (key: string) => ({ key, label: key, txCount: 10, volumeUsd: 1000, txCount365d: 8, volumeUsd365d: 800 });
const run = (key: string, status: 'ok' | 'error' | 'running') => ({
  id: 1, key, trigger: 'manual', status, startedAt: '2026-12-12T03:10:00Z', finishedAt: status === 'running' ? null : '2026-12-12T03:12:00Z', stats: { wallets: 12, trades: 3400, nested: { a: 1 } }, log: 'started\nsynced 12 wallets',
});

const FULL: [RegExp, unknown][] = [
  [/\/auth\/refresh$/, { accessToken: 't', tokenType: 'bearer', expiresIn: 900 }],
  [/\/admin\/analytics\/catalog$/, catalog],
  [/\/admin\/analytics\/overview$/, {
    counts: { people: 214, appUsers: 14, trackedPeople: 200, wallets: 230, trades: 51000, transfers: 12000, tokens: 1800, segments: 3, campaigns: 4 },
    freshness: { lastSync: '2026-12-12T03:20:00Z', lastSnapshot: '2026-12-12T03:40:00Z', metricsAt: '2026-12-12T03:50:00Z', pricedTradesPct: 0.94, tokensCategorised: 1200, tokensSpam: 300, tokensManual: 4 },
    syncStatus: [{ status: 'ok', wallets: 200 }, { status: 'error', wallets: 3 }, { status: 'skipped_bot', wallets: 12 }, { status: 'pending', wallets: 15 }],
    syncErrors: [{ address: W1, error: 'CoinGecko 429', at: '2026-12-12T03:21:00Z' }],
    charts: {
      dailyTrades: days(120).map((day, i) => ({ day, trades: 200 + (i % 9) * 30, volumeUsd: 90000 + i * 500 })),
      txTypes: [{ key: 'swap', count: 51000 }, { key: 'transfer', count: 12000 }],
      protocols: [{ key: 'raydium', count: 20000, volumeUsd: 4e6 }, { key: 'orca', count: 9000, volumeUsd: 2e6 }, { key: '', count: 10, volumeUsd: 0 }],
      categories: [{ key: 'meme', valueUsd: 4e5 }, { key: 'defi', valueUsd: 2e5 }, { key: 'stablecoin', valueUsd: 9e5 }, ...'abcdefgh'.split('').map((k) => ({ key: k, valueUsd: 100 }))],
      sizeBands: [{ key: 'shrimp', people: 90 }, { key: 'fish', people: 80 }, { key: 'dolphin', people: 30 }, { key: 'whale', people: 14 }],
      coverage: [{ bucket: '90–100%', people: 180 }, { bucket: '< 50%', people: 10 }],
    },
  }],
  [/\/admin\/analytics\/people\/query$/, { total: 214, appUsers: 14, rows: [person(1), person(2), person(3)] }],
  [/\/admin\/analytics\/people\/group$/, { groups: [{ key: 'fish', people: 80, sum: 1e5, median: 900 }, { key: '', people: 2, sum: null, median: null }] }],
  [/\/admin\/analytics\/people\/\d+\/activity/, { total: 120, rows: [
    { type: 'swap', at: '2026-12-11T10:00:00Z', wallet: W1, txHash: TX, summary: '1.2 SOL → 30,000 BONK', valueUsd: 250, protocol: 'raydium' },
    { type: 'transfer', at: '2026-12-10T10:00:00Z', wallet: W1, txHash: TX, summary: 'received 10 USDC', valueUsd: 10, protocol: null },
  ] }],
  [/\/admin\/analytics\/people\/\d+\/explain$/, { matches: false, conditions: [{ text: 'portfolio_usd >= 1k', actual: 1234.5, pass: true }, { text: 'size_band IN (whale)', actual: 'fish', pass: false }] }],
  [/\/admin\/analytics\/people\/\d+$/, {
    person: { personId: 1, kind: 'app', userId: 101, label: 'player1', source: 'app', wallets: [W1] },
    metrics: { portfolio_usd: 1234.5, volume_usd_365d: 99000, size_band: 'fish', top_category: 'meme', win_rate_pct: 0.6, last_seen: '2026-12-01', score_degen: 0.7 },
    scores: [{ key: 'score_degen', label: 'Degen', value: 0.7, desc: 'Share of volume in meme and long-tail tokens.' }, { key: 'score_bot', label: 'Bot', value: 0.05, desc: 'Max trades per day / 100.' }],
    wallets: [{ address: W1, syncStatus: 'ok', syncError: null, lastSyncedAt: '2026-12-12T03:20:00Z', firstSeenAt: '2025-01-03' }],
    history: days(30).map((day, i) => ({ day, valueUsd: 1000 + i * 10 })),
    allocation: [{ category: 'meme', valueUsd: 700 }, { category: 'stablecoin', valueUsd: 534.5 }],
    categories: [{ category: 'meme', distinctBought: 5, distinctHeld: 2, boughtUsd: 3000, soldUsd: 2500, netInvestedUsd: 500, heldUsd: 700, buyCount: 20, sellCount: 15 }],
    txTypes: [stat('swap'), stat('transfer')],
    protocols: [stat('raydium')],
    holdings: [
      { mint: MINT, symbol: 'BONK', category: 'meme', isSpam: false, wallet: W1, amount: '30000.5', priceUsd: 0.00002, valueUsd: 0.6, liquidityUsd: 2e7 },
      { mint: W1, symbol: 'SCAM', category: null, isSpam: true, wallet: W1, amount: '1', priceUsd: null, valueUsd: null, liquidityUsd: null },
    ],
    pnl: [{ mint: MINT, symbol: 'BONK', realizedUsd: 40, unrealizedUsd: -5, buys: 3, sells: 2 }],
    counterparties: [{ address: W1, transfers: 4, valueUsd: 100, lastAt: '2026-12-01T00:00:00Z' }],
  }],
  [/\/admin\/analytics\/rule\/format$/, { text: 'portfolio_usd >= 1k' }],
  [/\/admin\/analytics\/rule\/parse$/, { rule, text: 'portfolio_usd >= 1k' }],
  [/\/admin\/analytics\/segments$/, { segments: [{ id: 1, name: 'Meme buyers', rule, text: 'portfolio_usd >= 1k', peopleCount: 120, appUserCount: 7, updatedAt: '2026-12-10T00:00:00Z' }] }],
  [/\/audience\/preview$/, {
    population: { people: 214, appUsers: 14 }, eligible: { people: 120, appUsers: 7 }, maxBudget: '500',
    tiers: [{ name: 'Meme buyers', matchedPeople: 120, matchedAppUsers: 7, slots: 50, budget: '500', sample: [{ personId: 1, label: 'player1', kind: 'app', volumeUsd365d: 99000, portfolioUsd: 1234 }] }],
  }],
  [/\/admin\/analytics\/jobs$/, { jobs: [
    { key: 'sync-wallets', title: 'Sync wallets', about: 'Trades, transfers and PnL from CoinGecko', lastRun: run('sync-wallets', 'ok') },
    { key: 'metrics', title: 'Metrics', about: 'Rebuild the metrics', lastRun: run('metrics', 'error') },
    { key: 'tokens', title: 'Tokens', about: 'Price and categorise tokens', lastRun: null },
  ], running: null, nextDailyAt: '2026-12-13T03:10:00Z' }],
  [/\/admin\/analytics\/data\/tokens/, { name: 'tokens', columns: ['mint', 'symbol', 'category', 'isSpam', 'priceUsd', 'liquidityUsd', 'updatedAt'], total: 1800, rows: [
    { mint: MINT, symbol: 'BONK', category: 'meme', isSpam: false, priceUsd: '0.00002', liquidityUsd: '20000000', updatedAt: '2026-12-12T03:30:00Z' },
  ] }],
  [/\/admin\/analytics\/data\/(\w+)/, { name: 'people', columns: ['personId', 'kind', 'label', 'wallets', 'portfolioUsd'], total: 1, rows: [{ personId: 1, kind: 'app', label: 'player1', wallets: [W1], portfolioUsd: 1234 }] }],
  [/\/admin\/campaigns$/, { campaigns: [
    { id: 1, title: { tr: 'Tanıtım', en: 'Intro' }, status: 'published', isOnboarding: true, opensAt: null },
    { id: 2, title: { tr: 'BONK', en: 'BONK quiz' }, status: 'published', isOnboarding: false, opensAt: '2026-12-01T00:00:00Z' },
  ] }],
  [/\/admin\/campaigns\/2$/, {
    id: 2, status: 'draft', publishedAt: null, eligibleCount: 0, eligibleAccounts: null, title: { tr: 'BONK', en: 'BONK quiz' }, isOnboarding: false, penaltySeconds: 30,
    eligibility: 'segment', audience: 'eligible', tiers: [{ name: 'Meme buyers', rewardPerUser: '10', maxWinners: 50, rule }], content: [], questions: [],
  }],
  [/\/admin\/campaigns\/\d+\/tracking$/, {
    campaign: { id: 2, title: { tr: 'BONK', en: 'BONK quiz' }, status: 'published', isOnboarding: false, opensAt: '2026-12-01T00:00:00Z', closesAt: null },
    eligibleWallets: 30, tiers: [{ name: 'Gold', maxWinners: 10, filled: 4, eligible: 20 }],
    funnel: { joined: 20, started: 18, finished: 10, won: 4, missed: 6, disqualified: 0, flagged: 1, wrong_answers: 12 },
    wrongAnswers: [{ wrong: 0, count: 4 }, { wrong: 5, count: 1 }], finishTimeline: [{ minute: 1, count: 2 }, { minute: 3, count: 5 }],
    participants: [{ userId: 101, email: 'secret@example.com', tier: 'Gold', outcome: 'won', slotNo: 1, wrong: 0, completedAt: '2026-12-01T00:02:00Z', flags: ['fast_answer'], address: W1 }],
  }],
  [/\/admin\/campaigns\/\d+\/tasks$/, { tasks: [{ id: 1, campaignId: 2, title: { tr: 'Tut', en: 'Hold BONK' }, body: { tr: 'b', en: 'b' }, tokenAddress: MINT, minAmount: '1000', holdDays: 10, bonus: '5', enabled: true, holding: 3, completed: 1, broken: 0 }] }],
  [/\/admin\/tasks\/payouts$/, { payouts: [{ taskId: 1, userId: 101, title: { tr: 'Tut', en: 'Hold BONK' }, address: W1, bonus: '5', completedAt: '2026-12-11T00:00:00Z', paidTx: null }] }],
  [/\/admin\/leaderboards$/, { boards: [
    { id: 1, key: 'earned', title: { tr: 'Kazanç', en: 'Top earners' }, kind: 'earned', metric: null, unit: null, enabled: true, position: 0 },
    { id: 2, key: 'meme', title: { tr: 'Meme', en: 'Meme buyers' }, kind: 'metric', metric: 'category.bought_usd|meme', unit: { tr: '$', en: '$' }, enabled: false, position: 1 },
  ] }],
  [/\/admin\/stats$/, {
    totals: { users: 14, onboarded: 10, new_7d: 3, with_wallet: 9, wallets: 11, participations: 40, wins: 8, finished: 30 },
    funnel: [{ step: 'Kayıt', count: 14 }, { step: 'Cüzdan doğruladı', count: 9 }], signups: days(30).map((day) => ({ day, count: 1 })),
    campaigns: {}, recent: [], topEarners: [], totalOwed: '80',
  }],
  [/\/admin\/users/, { total: 1, page: 1, size: 50, users: [{ id: 101, status: 'active', created_at: '2026-11-01T00:00:00Z', onboarded_at: '2026-11-01T00:00:00Z', email: 'secret@example.com', providers: 'google', wallets: 1, participations: 3, wins: 1 }] }],
  [/\/admin\/support/, { requests: [{ id: 1, userId: 101, who: 'secret@example.com', kind: 'complaint', status: 'open', token: null, network: null, txHash: null, message: 'Help', reply: null, createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z' }] }],
];

/** The same answers with every list empty and every count zero: a fresh install. */
function emptied(v: unknown): unknown {
  if (Array.isArray(v)) return [];
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'accessToken' || k === 'tokenType' || k === 'name' || k === 'kind' || k === 'person' ? x : emptied(x)]));
  return typeof v === 'number' ? 0 : v;
}

let role: 'admin' | 'jury' = 'admin';
let empty = false;
let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  sessionStorage.clear();
  sessionStorage.setItem('finscope.console.session', '1');
  container = document.createElement('div');
  document.body.appendChild(container);
  window.scrollTo = () => undefined;
  vi.stubGlobal('fetch', vi.fn(async (input: string) => {
    const path = input.replace(/^https?:\/\/[^/]+/, '');
    if (path.endsWith('/admin/whoami')) return new Response(JSON.stringify({ role }), { status: 200 });
    const hit = FULL.find(([re]) => re.test(path.split('?')[0]!));
    if (!hit) return new Response(JSON.stringify({ code: 'not_found' }), { status: 404 });
    const keep = /refresh|catalog|campaigns\/2$/.test(path);
    return new Response(JSON.stringify(empty && !keep ? emptied(hit[1]) : hit[1]), { status: 200 });
  }));
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

/** Lets queries and renders finish: waits until the page stops changing for a few ticks (slow CI machines included). */
async function settle(max = 200): Promise<void> {
  let last = '';
  let same = 0;
  for (let i = 0; i < max && same < 12; i++) { // 12 ticks: longer than the 350 ms debounce of queries
    await act(() => new Promise((r) => setTimeout(r, 40)));
    const now = container.innerHTML;
    same = now === last ? same + 1 : 0;
    last = now;
  }
}

async function show(hash: string): Promise<string> {
  history.replaceState(null, '', `/console/${hash}`);
  const client = new QueryClient({ defaultOptions: { queries: { retry: 0, refetchOnWindowFocus: false, refetchInterval: false } } });
  await act(async () => {
    root = createRoot(container);
    root.render(<QueryClientProvider client={client}><App /></QueryClientProvider>);
  });
  await settle();
  return container.textContent ?? '';
}

/** each page, with a text it shows with data and one it shows without */
const PAGES: [string, string, string][] = [
  ['#/overview', 'Daily trading', 'No analytics data yet'],
  ['#/people', 'player1', 'Nobody matches'],
  ['#/person/1', 'Does this person match', 'No scores yet'],
  ['#/segments', 'Meme buyers', 'No segments yet'],
  ['#/campaigns', 'BONK quiz', 'Create from CoinGecko'],
  ['#/campaign/2', 'Audience preview', 'Audience preview'],
  ['#/tracking/2', 'Slots left', 'Slots left'],
  ['#/boards', 'Meme buyers', 'No leaderboards yet'],
  ['#/tasks', 'Hold BONK', 'there is no campaign'],
  ['#/users', 'secret@example.com', 'No accounts'],
  ['#/support', 'Help', 'No requests here'],
  ['#/data/tokens', 'BONK', 'No rows'],
  ['#/data/people', 'player1', 'No rows'],
  ['#/system', 'Sync wallets', 'No jobs registered'],
  ['#/token-analysis', 'Token analysis', 'Token analysis'],
  ['#/wallet-analysis', 'Wallet', 'Wallet'],
];

describe.each([false, true])('every page renders (empty data: %s)', (isEmpty) => {
  it.each(PAGES)('%s as an admin', async (hash, full, none) => {
    role = 'admin';
    empty = isEmpty;
    const errors: unknown[] = [];
    const spy = vi.spyOn(console, 'error').mockImplementation((...a) => errors.push(a));
    const text = await show(hash);
    spy.mockRestore();
    expect(text).toContain('Finorbit console');
    expect(text).toContain(isEmpty ? none : full);
    expect(text).not.toMatch(/unexpected shape|Could not load|Loading/);
    expect(errors).toEqual([]);
  });
});

describe('jury mode', () => {
  beforeEach(() => { role = 'jury'; empty = false; });

  it('hides personal-data pages from the navigation and the URL', async () => {
    const text = await show('#/users');
    expect(text).not.toContain('App users');
    expect(text).not.toContain('secret@example.com');
    expect(text).toContain('only open to full admins');
  });

  it('shows no writes on the analytics pages', async () => {
    for (const hash of ['#/people', '#/segments', '#/system', '#/boards', '#/tasks', '#/tracking/2', '#/person/1', '#/data/tokens']) {
      act(() => root?.unmount());
      const text = await show(hash);
      for (const write of ['Save as segment', 'Track more wallets', 'Delete', 'Run the whole nightly order', 'New board', 'Check now', 'Mark paid', 'Disqualify', 'Ban']) {
        expect(text, `${hash}: ${write}`).not.toContain(write);
      }
      expect(text).not.toContain('secret@example.com');
    }
  });

  it('turns "create campaign" into a preview', async () => {
    const text = await show('#/segments');
    expect(text).toContain('Preview campaign');
    expect(text).not.toContain('Create campaign');
  });
});

// ---------- interactions ----------

const byText = (sel: string, text: string) => [...container.querySelectorAll<HTMLElement>(sel)].find((e) => e.textContent?.trim() === text);
async function click(el: Element | undefined) {
  expect(el).toBeTruthy();
  await act(async () => { (el as HTMLElement).click(); });
  await settle();
}
async function pick(el: Element | null | undefined, value: string) {
  expect(el).toBeTruthy();
  await act(async () => {
    const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
    el!.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
  });
  await settle();
}
const sent = (path: RegExp) => (vi.mocked(fetch).mock.calls as [string, RequestInit?][]).filter(([u]) => path.test(u)).map(([, init]) => JSON.parse(String(init?.body ?? 'null')));

describe('interactions', () => {
  beforeEach(() => { role = 'admin'; empty = false; });

  it('builds a family condition with a window in People and sends it', async () => {
    await show('#/people');
    await click(byText('button', '+ Condition'));
    const metricSelect = container.querySelector<HTMLSelectElement>('.cond select.metric');
    await pick(metricSelect, 'category.buy_count');
    expect(container.querySelector<HTMLSelectElement>('.cond select.param')?.value).toBe('meme');
    await pick(container.querySelector('.cond .num-input input'), '3');
    await pick(container.querySelector('.cond .when select'), '30');
    await click(byText('label', 'first time')?.querySelector('input') ?? undefined);
    await act(() => new Promise((r) => setTimeout(r, 450)));
    const last = sent(/people\/query$/).at(-1);
    expect(last.rule).toEqual({ op: 'and', rules: [{ metric: 'category.buy_count', param: 'meme', cmp: '>=', value: 3, window: { lastDays: 30 }, first: true }] });
    expect(container.textContent).toContain('1 condition');
  });

  it('asks for a mint on a token condition and waits for it', async () => {
    await show('#/people');
    await click(byText('button', '+ Condition'));
    await pick(container.querySelector('.cond select.metric'), 'token.held_usd');
    expect(container.querySelector('.cond input.mint')).toBeTruthy();
    await pick(container.querySelector('.cond .num-input input'), '50');
    expect(container.textContent).toContain('Finish the rule');
    await pick(container.querySelector('.cond input.mint'), MINT);
    expect(container.textContent).not.toContain('Finish the rule');
  });

  it('groups people and adds a column', async () => {
    await show('#/people');
    await click(byText('button', 'Group by…'));
    expect(container.textContent).toContain('Fish ($1K – $100K)');
    await pick(container.querySelector('.colpicker select'), 'category.bought_usd');
    await click(byText('.colpicker button', 'Add'));
    expect(container.querySelector('.colpicker .chips')?.textContent).toContain('Bought ($) · Meme');
  });

  it('turns a new campaign into a segment campaign with a live audience preview', async () => {
    await show('#/campaign/new');
    const eligibility = [...container.querySelectorAll('select')].find((s) => [...s.options].some((o) => o.value === 'segment'));
    await pick(eligibility, 'segment');
    await click(byText('button', '+ Tier'));
    expect(container.textContent).toContain('Audience preview');
    await act(() => new Promise((r) => setTimeout(r, 700)));
    await settle();
    expect(sent(/audience\/preview$/).at(-1)).toEqual({ tiers: [{ name: 'Tier 1', rewardPerUser: '10', maxWinners: 10, rule: { op: 'and', rules: [] } }] });
    expect(container.textContent).toContain('Eligible app accounts');
    expect(container.textContent).toContain('player1');
  });

  it('explains a person against a rule, condition by condition', async () => {
    await show('#/person/1');
    await click(byText('button', '+ Condition'));
    await pick(container.querySelector('.cond .num-input input'), '1000');
    await act(() => new Promise((r) => setTimeout(r, 500)));
    await settle();
    expect(sent(/explain$/).at(-1)).toEqual({ rule: { op: 'and', rules: [{ metric: 'portfolio_usd', cmp: '>=', value: 1000 }] } });
    const explain = container.querySelector('.explain')?.textContent ?? '';
    expect(explain).toContain('Does not match');
    expect(explain).toContain('actual: 1,234.5');
    expect(explain).toContain('actual: Fish ($1K – $100K)');
  });

  it('opens a segment as a jury preview campaign', async () => {
    role = 'jury';
    await show('#/segments');
    await click(byText('button', 'Preview campaign'));
    expect(container.textContent).toContain('Preview of a campaign for the segment');
    expect(container.textContent).not.toContain('Save draft');
    expect(container.textContent).toContain('Audience preview');
  });
});

describe('useDebounced', () => {
  it('settles on content, without re-rendering forever on a fresh object each render', async () => {
    let renders = 0;
    function Probe() {
      renders++;
      useDebounced({ a: 1 }, 20);
      return null;
    }
    await act(async () => {
      root = createRoot(container);
      root.render(<Probe />);
    });
    await act(() => new Promise((r) => setTimeout(r, 300)));
    expect(renders).toBeLessThan(4);
  });
});
