import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import {
  AdminCampaign,
  AnalyticsCatalog,
  AudiencePreview,
  ExplainResult,
  PeopleGroupResult,
  PeopleQueryResult,
  ProfileSummary,
  RuleNlResult,
  Segment,
} from '@finscope/contracts';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { JobRegistry } from '../src/modules/analytics/application/jobs.js';
import { CHAT_MODEL, type ChatModel } from '../src/modules/analytics/ports/chat-model.js';
import { POOL } from '../src/shared/db/tokens.js';
import { DomainError } from '../src/shared/kernel/domain-error.js';
import { createFlow } from './flow.js';
import { buildApp } from './support.js';

let app: NestFastifyApplication;
let pool: Pool;
const flow = createFlow(() => app, 'sg');

/** The chat model the plain-English endpoint talks to: each test says what it answers. */
let answer: (system: string, user: string) => unknown = () => ({ query: '' });
const fakeChat: ChatModel = { json: async (system, user) => answer(system, user) };

const PASSWORD = 'correct horse battery staple';
const JURY = 'judges see everything, change nothing';
let admin = '';
let jury = '';

const MEME = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const AI = 'AiTokenMint11111111111111111111111111111111';
const SPAM = 'SpamTokenMint111111111111111111111111111111';
const SOL = 'So11111111111111111111111111111111111111112';
const day = (ago: number) => new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10);

interface Fixture {
  alice: { userId: number; personId: number; token: string };
  bob: { userId: number; personId: number; token: string };
  carol: { userId: number; personId: number; token: string };
  dave: { userId: number; token: string };
  whale: { personId: number };
}
let fx: Fixture;

async function person(kind: 'app' | 'tracked', userId: number | null, source: string, label: string | null, wallet: string | null): Promise<number> {
  const { rows } = await pool.query('insert into core.analytics_people (kind, user_id, source, label) values ($1, $2, $3, $4) returning id', [kind, userId, source, label]);
  const id = Number(rows[0].id);
  if (wallet) await pool.query("insert into core.analytics_wallets (address, person_id, sync_status) values ($1, $2, 'ok')", [wallet, id]);
  return id;
}

/** Metrics by catalog key; the table names a key with digits the drizzle way (volume_usd_365d -> volume_usd365d). */
async function metrics(personId: number, values: Record<string, unknown>) {
  const columns = ['person_id', ...Object.keys(values).map((k) => k.replace(/_(\d)/g, '$1'))];
  const params = [personId, ...Object.values(values)];
  await pool.query(`insert into core.analytics_person_metrics (${columns.join(', ')}) values (${params.map((_, i) => `$${i + 1}`).join(', ')})`, params);
}

const tokenDay = (personId: number, ago: number, mint: string, buys: number, boughtUsd: number) =>
  pool.query('insert into core.analytics_token_days (person_id, day, mint, buy_count, bought_usd) values ($1, $2, $3, $4, $5)', [personId, day(ago), mint, buys, boughtUsd]);
const activityDay = (personId: number, ago: number, txType: string, protocol: string, txCount: number, volumeUsd: number) =>
  pool.query('insert into core.analytics_activity_days (person_id, day, tx_type, protocol, tx_count, priced_count, volume_usd) values ($1, $2, $3, $4, $5, $5, $6)', [
    personId, day(ago), txType, protocol, txCount, volumeUsd,
  ]);
const holding = (personId: number, wallet: string, ago: number, mint: string, valueUsd: number) =>
  pool.query('insert into core.analytics_holdings (day, wallet, person_id, mint, amount, value_usd) values ($1, $2, $3, $4, 1, $5)', [day(ago), wallet, personId, mint, valueUsd]);

async function seed(): Promise<Fixture> {
  await pool.query(`truncate core.analytics_people, core.analytics_wallets, core.analytics_tokens, core.analytics_holdings, core.analytics_token_days,
    core.analytics_activity_days, core.analytics_person_metrics, core.analytics_segments, core.analytics_token_pnl, core.analytics_job_runs restart identity cascade`);
  const account = async (nickname: string | null) => {
    const s = await flow.newUser();
    if (nickname) expect((await flow.api('PATCH', '/me', s.accessToken, { nickname })).statusCode).toBe(200);
    await pool.query('update core.users set onboarded_at = now() where id = $1', [s.user.id]);
    return { userId: s.user.id, token: s.accessToken };
  };
  const [a, b, c, d] = [await account('Alice Trader'), await account('Bobby'), await account(null), await account(null)];
  await pool.query(`insert into core.analytics_tokens (mint, symbol, name, category, is_spam) values
    ($1, 'BONK', 'Bonk', 'meme', false), ($2, 'AIX', 'AI token', 'ai', false), ($3, 'SPAM', 'Free money', 'meme', true), ($4, 'SOL', 'Wrapped SOL', 'l1', false)`, [MEME, AI, SPAM, SOL]);

  const alice = await person('app', a.userId, 'app', null, 'AliceWallet1111');
  await metrics(alice, {
    portfolio_usd: 5000, size_band: 'fish', volume_usd_365d: 20000, total_volume_usd: 25000, tx_count: 120, wallet_age_days: 500, active_months: 8,
    score_trader: 0.7, score_degen: 0.65, top_category: 'meme', top_protocol: 'raydium', last_seen: day(2), first_seen: day(500),
  });
  await tokenDay(alice, 5, MEME, 3, 600);
  await tokenDay(alice, 100, AI, 1, 50);
  await activityDay(alice, 5, 'swap', 'raydium', 5, 650);
  await activityDay(alice, 100, 'swap', 'orca', 1, 50);
  await holding(alice, 'AliceWallet1111', 1, MEME, 1000);
  await holding(alice, 'AliceWallet1111', 1, AI, 800);
  await holding(alice, 'AliceWallet1111', 1, SOL, 3200);
  await holding(alice, 'AliceWallet1111', 40, MEME, 100);

  const bob = await person('app', b.userId, 'app', null, 'BobWallet2222');
  await metrics(bob, { portfolio_usd: 300, size_band: 'shrimp', volume_usd_365d: 900, tx_count: 5, score_trader: 0.1, top_category: 'ai', last_seen: day(10) });
  await tokenDay(bob, 10, AI, 2, 300);
  await tokenDay(bob, 3, SPAM, 1, 9999); // a spam token never counts
  await activityDay(bob, 10, 'swap', 'orca', 5, 300);
  await holding(bob, 'BobWallet2222', 1, AI, 300);

  const carol = await person('app', c.userId, 'app', null, null);
  await metrics(carol, {});

  const whale = await person('tracked', null, 'top_holder', 'BONK top holder', 'WhaleWallet3333');
  await metrics(whale, { portfolio_usd: 2_000_000, size_band: 'whale', volume_usd_365d: 5_000_000, tx_count: 900, top_category: 'meme', top_protocol: 'raydium' });
  await tokenDay(whale, 3, MEME, 10, 100_000);
  await activityDay(whale, 3, 'swap', 'raydium', 10, 100_000);
  await holding(whale, 'WhaleWallet3333', 1, MEME, 2_000_000);

  return {
    alice: { ...a, personId: alice },
    bob: { ...b, personId: bob },
    carol: { ...c, personId: carol },
    dave: d,
    whale: { personId: whale },
  };
}

beforeAll(async () => {
  app = await buildApp(inject('databaseUrl'), { ADMIN_PASSWORD: PASSWORD, ADMIN_EMAILS: 'admin@example.com', JURY_PASSWORD: JURY }, [[CHAT_MODEL, fakeChat]]);
  pool = app.get<Pool>(POOL);
  const login = async (password: string) => (await flow.api('POST', '/auth/admin', undefined, { password })).json().accessToken as string;
  admin = await login(PASSWORD);
  jury = await login(JURY);
  fx = await seed();
});
/** The database is shared with the other test files: what this file made goes again. */
const madeCampaigns: number[] = [];
const madeBoards: number[] = [];
afterAll(async () => {
  await pool.query('delete from core.profile_summaries where user_id = any($1)', [[fx.alice.userId, fx.bob.userId, fx.carol.userId, fx.dave.userId]]);
  await pool.query('delete from core.leaderboards where id = any($1)', [madeBoards]);
  await pool.query("update core.campaigns set status = 'closed' where id = any($1) and status = 'published'", [madeCampaigns]);
  await pool.query(`truncate core.analytics_people, core.analytics_wallets, core.analytics_tokens, core.analytics_holdings, core.analytics_token_days,
    core.analytics_activity_days, core.analytics_person_metrics, core.analytics_segments restart identity cascade`);
  await app.close();
});

const post = (url: string, payload: unknown, as = admin) => flow.api('POST', url, as, payload);
const query = async (body: object) => {
  const res = await post('/admin/analytics/people/query', body);
  expect(res.statusCode, res.body).toBe(200);
  return PeopleQueryResult.parse(res.json());
};
const publish = async (input: Parameters<typeof flow.createAndPublish>[1]) => {
  const made = await flow.createAndPublish(admin, input);
  madeCampaigns.push(made.id);
  return made;
};
const tierRule = (metric: string, value: number, param: string | null = null) => ({ op: 'and' as const, rules: [{ metric, param, cmp: '>=', value }] });
const run = (key: string) => app.get(JobRegistry).get(key)!.run({ log: () => undefined, stats: {}, cancelled: false });

describe('segment catalog and rule language', () => {
  it('lists the catalog with the DEXes in the data, most volume first', async () => {
    const res = await flow.api('GET', '/admin/analytics/catalog', admin);
    expect(res.statusCode).toBe(200);
    const catalog = AnalyticsCatalog.parse(res.json());
    expect(catalog.protocols).toEqual(['raydium', 'orca']);
    expect(catalog.metrics.find((m) => m.key === 'top_protocol')!.values).toEqual(['raydium', 'orca']);
    expect(catalog.metrics.find((m) => m.key === 'category.bought_usd')).toMatchObject({ family: 'category', windowed: true, type: 'usd' });
    expect(catalog.metrics.find((m) => m.key === 'token.held_usd')).toMatchObject({ family: 'token', asOf: true });
    expect(catalog.txTypes).toEqual(['swap', 'transfer']);
    expect(catalog.categories.map((c) => c.key)).toContain('lst');
  });

  it('parses and formats the text form, and says what is wrong with a bad rule', async () => {
    const parsed = await post('/admin/analytics/rule/parse', { text: 'category[meme].bought_usd>1k within 30d and size_band in (whale,dolphin)' });
    expect(parsed.statusCode).toBe(200);
    expect(parsed.json().text).toBe('category[meme].bought_usd > 1000 WITHIN 30d AND size_band IN (whale, dolphin)');
    const formatted = await post('/admin/analytics/rule/format', { rule: parsed.json().rule });
    expect(formatted.json()).toEqual({ text: parsed.json().text });
    const bad = await post('/admin/analytics/rule/parse', { text: 'category[memes].bought_usd > 1' });
    expect(bad.statusCode).toBe(422);
    expect(bad.json()).toEqual({ code: 'rule_invalid', details: { message: "unknown category 'memes' (did you mean: meme)" } });
  });

  it('turns plain English into a rule with the chat model, repairing near misses; an unavailable model passes through', async () => {
    let prompt = '';
    answer = (system) => {
      prompt = system;
      return { query: 'category[Memes].bought_usd > 100 WITHIN 30d AND protocol[raydum].tx_count > 0', assumptions: ['"lately" means 30 days'] };
    };
    const res = await post('/admin/analytics/rule/nl', { text: 'meme buyers on raydium lately' });
    expect(res.statusCode, res.body).toBe(200);
    expect(RuleNlResult.parse(res.json())).toMatchObject({
      text: 'category[meme].bought_usd > 100 WITHIN 30d AND protocol[raydium].tx_count > 0',
      notes: ["Read category 'Memes' as 'meme'.", "Read DEX 'raydum' as 'raydium'.", 'Assumed: "lately" means 30 days'],
    });
    expect(prompt).toContain(`Today is ${day(0)}`);
    expect(prompt).toContain('raydium, orca');

    answer = () => ({ query: '', unsupported: ['no social data'] });
    const none = await post('/admin/analytics/rule/nl', { text: 'famous people' });
    expect([none.statusCode, none.json().code]).toEqual([422, 'nl_no_rule']);

    answer = () => {
      throw new DomainError('unavailable', 'ai_unavailable');
    };
    const down = await post('/admin/analytics/rule/nl', { text: 'meme buyers' });
    expect([down.statusCode, down.json()]).toEqual([503, { code: 'ai_unavailable' }]);
  });
});

describe('people', () => {
  it('finds people by rule with catalog and family columns, sorted, labelled by nickname and never by email', async () => {
    const result = await query({
      rule: { op: 'and', rules: [{ metric: 'category.bought_usd', param: 'meme', cmp: '>', value: 100, window: { lastDays: 30 } }] },
      columns: ['portfolio_usd', 'category[meme].bought_usd', 'size_band', 'last_seen', 'protocol[raydium].tx_count'],
      sort: 'volume_usd_365d',
    });
    expect([result.total, result.appUsers]).toEqual([2, 1]);
    expect(result.rows.map((r) => r.label)).toEqual(['BONK top holder', 'Alice Trader']);
    expect(result.rows[1]).toMatchObject({
      kind: 'app', userId: fx.alice.userId, source: 'app', wallets: ['AliceWallet1111'],
      values: { portfolio_usd: 5000, 'category[meme].bought_usd': 600, size_band: 'fish', last_seen: day(2), 'protocol[raydium].tx_count': 5 },
    });
    expect(JSON.stringify(result)).not.toContain('@example.com');
  });

  it('pages, sorts either way, searches nicknames, labels and wallets, and narrows to app accounts or tracked wallets', async () => {
    const all = await query({ columns: ['tx_count'], sort: 'tx_count', dir: 'asc', size: 2, page: 1 });
    expect(all.total).toBe(4);
    expect(all.appUsers).toBe(3);
    expect(all.rows.map((r) => r.values.tx_count)).toEqual([0, 5]);
    expect((await query({ columns: ['tx_count'], sort: 'tx_count', dir: 'asc', size: 2, page: 2 })).rows.map((r) => r.values.tx_count)).toEqual([120, 900]);
    expect((await query({ q: 'alice' })).rows.map((r) => r.personId)).toEqual([fx.alice.personId]);
    expect((await query({ q: 'BobWall' })).rows.map((r) => r.personId)).toEqual([fx.bob.personId]);
    expect((await query({ q: 'top holder' })).rows.map((r) => r.personId)).toEqual([fx.whale.personId]);
    expect((await query({ scope: 'tracked' })).rows.map((r) => r.personId)).toEqual([fx.whale.personId]);
    expect((await query({ scope: 'app' })).total).toBe(3);
    const bad = await post('/admin/analytics/people/query', { columns: ['category.bought_usd'] });
    expect([bad.statusCode, bad.json().code]).toEqual([422, 'column_invalid']);
  });

  it('reads windows, FIRST, holdings now and on a past day, and leaves spam out', async () => {
    const ids = async (text: string) => {
      const parsed = await post('/admin/analytics/rule/parse', { text });
      expect(parsed.statusCode, parsed.body).toBe(200);
      return (await query({ rule: parsed.json().rule })).rows.map((r) => r.personId).sort();
    };
    expect(await ids('FIRST category[ai].buy_count >= 1 WITHIN 30d')).toEqual([fx.bob.personId]);
    expect(await ids('category[ai].buy_count >= 1')).toEqual([fx.alice.personId, fx.bob.personId].sort());
    expect(await ids('category[meme].held_usd >= 500')).toEqual([fx.alice.personId, fx.whale.personId].sort());
    expect(await ids(`category[meme].held_usd >= 500 ASOF ${day(40)}`)).toEqual([]);
    expect(await ids(`portfolio_usd >= 50 ASOF ${day(40)}`)).toEqual([fx.alice.personId]);
    expect(await ids(`token[${AI}].held_usd > 0 AND kind = app`)).toEqual([fx.alice.personId, fx.bob.personId].sort());
    expect(await ids('category[meme].bought_usd > 5k')).toEqual([fx.whale.personId]);
    expect(await ids('protocol[orca].tx_count >= 1 WITHIN 30d')).toEqual([fx.bob.personId]);
    expect(await ids('NOT txtype[swap].tx_count > 0')).toEqual([fx.carol.personId]);
    expect(await ids(`active_months >= 1 BETWEEN ${day(120)} AND ${day(50)}`)).toEqual([fx.alice.personId]);
  });

  it('groups people by a field, with the sum and median of a metric, or each family group by its own number', async () => {
    const bySize = await post('/admin/analytics/people/group', { by: 'size_band', metric: 'portfolio_usd' });
    expect(bySize.statusCode, bySize.body).toBe(200);
    expect(PeopleGroupResult.parse(bySize.json()).groups).toEqual([
      { key: 'shrimp', people: 2, sum: 300, median: 150 },
      { key: 'fish', people: 1, sum: 5000, median: 5000 },
      { key: 'whale', people: 1, sum: 2_000_000, median: 2_000_000 },
    ]);
    const byCategory = (await post('/admin/analytics/people/group', { by: 'category', metric: 'category.bought_usd', scope: 'all' })).json();
    expect(byCategory.groups).toEqual([
      { key: 'ai', people: 2, sum: 350, median: 175 },
      { key: 'meme', people: 2, sum: 100_600, median: 50_300 },
    ]);
    const byProtocol = (await post('/admin/analytics/people/group', { by: 'protocol', scope: 'app' })).json();
    expect(byProtocol.groups).toEqual([
      { key: 'orca', people: 2, sum: null, median: null },
      { key: 'raydium', people: 1, sum: null, median: null },
    ]);
    expect((await post('/admin/analytics/people/group', { by: 'portfolio_usd' })).json().code).toBe('group_invalid');
  });

  it('explains one person condition by condition', async () => {
    const rule = { op: 'and', window: { lastDays: 30 }, rules: [
      { metric: 'portfolio_usd', cmp: '>=', value: 1000 },
      { metric: 'category.bought_usd', param: 'ai', cmp: '>=', value: 100 },
      { metric: 'top_protocol', cmp: 'in', value: ['raydium'] },
    ] };
    const res = await post(`/admin/analytics/people/${fx.alice.personId}/explain`, { rule });
    expect(res.statusCode, res.body).toBe(200);
    expect(ExplainResult.parse(res.json())).toEqual({
      matches: false,
      conditions: [
        { text: 'portfolio_usd >= 1000', actual: 5000, pass: true },
        { text: 'category[ai].bought_usd >= 100 WITHIN 30d', actual: 0, pass: false },
        { text: 'top_protocol IN (raydium)', actual: 'raydium', pass: true },
      ],
    });
    const bob = (await post(`/admin/analytics/people/${fx.bob.personId}/explain`, { rule: { op: 'or', rules: rule.rules } })).json();
    expect(bob.matches).toBe(true);
    expect((await post('/admin/analytics/people/999999/explain', { rule })).statusCode).toBe(404);
  });
});

describe('saved segments', () => {
  it('creates with its sizes, replaces, lists and deletes', async () => {
    const rule = { op: 'and', rules: [{ metric: 'category.bought_usd', param: 'meme', cmp: '>', value: 0 }] };
    const created = await flow.api('PUT', '/admin/analytics/segments/0', admin, { name: ' Meme buyers ', rule });
    expect(created.statusCode, created.body).toBe(200);
    const segment = Segment.parse(created.json());
    expect(segment).toMatchObject({ name: 'Meme buyers', text: 'category[meme].bought_usd > 0', peopleCount: 2, appUserCount: 1 });

    const replaced = await flow.api('PUT', `/admin/analytics/segments/${segment.id}`, admin, { name: 'Everyone', rule: { op: 'and', rules: [] } });
    expect(replaced.json()).toMatchObject({ id: segment.id, name: 'Everyone', text: '', peopleCount: 4, appUserCount: 3 });
    expect((await flow.api('GET', '/admin/analytics/segments', jury)).json().segments.map((s: Segment) => s.name)).toEqual(['Everyone']);

    expect((await flow.api('PUT', '/admin/analytics/segments/999999', admin, { name: 'x', rule })).statusCode).toBe(404);
    const invalid = await flow.api('PUT', '/admin/analytics/segments/0', admin, { name: 'x', rule: { op: 'and', rules: [{ metric: 'nope', cmp: '>', value: 1 }] } });
    expect([invalid.statusCode, invalid.json().code]).toEqual([422, 'rule_invalid']);

    expect((await flow.api('DELETE', `/admin/analytics/segments/${segment.id}`, jury)).json()).toEqual({ code: 'read_only' });
    expect((await flow.api('DELETE', `/admin/analytics/segments/${segment.id}`, admin)).statusCode).toBe(204);
    expect((await flow.api('DELETE', `/admin/analytics/segments/${segment.id}`, admin)).statusCode).toBe(404);
  });
});

describe('segment campaigns', () => {
  it('previews who each tier reaches: first match wins, places only for app accounts, exact budgets, samples', async () => {
    const res = await post('/admin/campaigns/0/audience/preview', {
      tiers: [
        { name: 'Whales', rewardPerUser: '10', maxWinners: 5, rule: { op: 'and', rules: [{ metric: 'size_band', cmp: 'in', value: ['whale', 'dolphin'] }] } },
        { name: 'Meme', rewardPerUser: '2.5', maxWinners: 1, rule: tierRule('category.bought_usd', 1, 'meme') },
        { name: 'Active', rewardPerUser: '0.1', maxWinners: 10, rule: tierRule('tx_count', 1) },
        { name: 'Nobody', rewardPerUser: '1', maxWinners: 1, rule: null },
      ],
    });
    expect(res.statusCode, res.body).toBe(200);
    const preview = AudiencePreview.parse(res.json());
    expect(preview.population).toEqual({ people: 4, appUsers: 3 });
    expect(preview.eligible).toEqual({ people: 3, appUsers: 2 });
    expect(preview.tiers.map((t) => [t.name, t.matchedPeople, t.matchedAppUsers, t.slots, t.budget])).toEqual([
      ['Whales', 1, 0, 0, '0'],
      ['Meme', 1, 1, 1, '2.5'],
      ['Active', 1, 1, 1, '0.1'],
      ['Nobody', 0, 0, 0, '0'],
    ]);
    expect(preview.maxBudget).toBe('2.6');
    expect(preview.tiers[0]!.sample).toEqual([{ personId: fx.whale.personId, label: 'BONK top holder', kind: 'tracked', volumeUsd365d: 5_000_000, portfolioUsd: 2_000_000 }]);
    expect(preview.tiers[1]!.sample[0]).toMatchObject({ label: 'Alice Trader', kind: 'app' });
    const bad = await post('/admin/campaigns/0/audience/preview', { tiers: [{ name: 'x', rewardPerUser: '1', maxWinners: 1, rule: { op: 'and', rules: [{ metric: 'nope', cmp: '>', value: 1 }] } }] });
    expect(bad.json()).toMatchObject({ code: 'rule_invalid', details: { tier: 0 } });
  });

  it('checks tier rules when a segment campaign is saved', async () => {
    const base = { title: { tr: 'S', en: 'S' }, isOnboarding: false, penaltySeconds: 30, eligibility: 'segment', audience: 'eligible', content: [], questions: [] };
    const missing = await flow.api('PUT', '/admin/campaigns/0', admin, { ...base, tiers: [{ name: 'Gold', rewardPerUser: '1', maxWinners: 1 }] });
    expect(missing.json()).toEqual({ code: 'tier_rule_missing', details: { tier: 0 } });
    const invalid = await flow.api('PUT', '/admin/campaigns/0', admin, {
      ...base, tiers: [{ name: 'Gold', rewardPerUser: '1', maxWinners: 1, rule: { op: 'and', rules: [{ metric: 'size_band', cmp: '>', value: 1 }] } }],
    });
    expect(invalid.json()).toMatchObject({ code: 'rule_invalid', details: { tier: 0 } });
    const saved = await flow.api('PUT', '/admin/campaigns/0', admin, { ...base, tiers: [{ name: 'Gold', rewardPerUser: '1', maxWinners: 1, rule: { op: 'and', rules: [{ metric: 'tx_count', cmp: '>=', value: '3' }] } }] });
    expect(saved.statusCode, saved.body).toBe(200);
    const campaign = AdminCampaign.parse(saved.json());
    expect(campaign.audience).toBe('eligible');
    expect(campaign.eligibility).toBe('segment');
    expect(campaign.tiers[0]!.rule).toEqual({ op: 'and', negate: false, rules: [{ metric: 'tx_count', cmp: '>=', value: 3, param: null }] });
  });

  it('freezes the app accounts of each tier at publish, and lists the campaign only to them', async () => {
    const { id, published } = await publish({
      eligibility: 'segment',
      audience: 'eligible',
      tiers: [
        { name: 'Gold', rewardPerUser: '10', maxWinners: 5, rule: tierRule('portfolio_usd', 1000) },
        { name: 'Silver', rewardPerUser: '1', maxWinners: 5, rule: tierRule('tx_count', 1) },
      ],
    });
    expect(published.statusCode, published.body).toBe(200);
    expect(published.json()).toMatchObject({ status: 'published', eligibleAccounts: 2, audience: 'eligible' });
    const { rows } = await pool.query(
      'select a.user_id, t.name from core.campaign_eligible_accounts a join core.campaign_tiers t on t.id = a.tier_id where a.campaign_id = $1 order by t.position',
      [id],
    );
    expect(rows.map((r) => [Number(r.user_id), r.name])).toEqual([[fx.alice.userId, 'Gold'], [fx.bob.userId, 'Silver']]);

    const listed = async (token: string) => (await flow.api('GET', '/campaigns', token)).json().campaigns.map((c: { id: number }) => c.id) as number[];
    expect(await listed(fx.alice.token)).toContain(id);
    expect(await listed(fx.bob.token)).toContain(id);
    expect(await listed(fx.carol.token)).not.toContain(id);
    expect(await listed(fx.dave.token)).not.toContain(id);
    const mine = (await flow.api('GET', `/campaigns/${id}`, fx.alice.token)).json();
    expect(mine.eligibility).toMatchObject({ eligible: true, rule: 'segment', tier: { name: 'Gold' } });

    // the same campaign listed to everyone: the outsider sees it, and why it is closed to them
    const open = await publish({ eligibility: 'segment', audience: 'all', tiers: [{ name: 'Gold', rewardPerUser: '1', maxWinners: 1, rule: tierRule('portfolio_usd', 1000) }] });
    expect(open.published.statusCode, open.published.body).toBe(200);
    const seen = (await flow.api('GET', '/campaigns', fx.carol.token)).json().campaigns.find((c: { id: number }) => c.id === open.id);
    expect(seen.eligibility).toMatchObject({ eligible: false, rule: 'segment' });
  });

  it('refuses to publish a segment campaign that matches no app account', async () => {
    const { published } = await publish({ eligibility: 'segment', tiers: [{ name: 'Gold', rewardPerUser: '1', maxWinners: 1, rule: tierRule('portfolio_usd', 1e9) }] });
    expect(published.json()).toEqual({ code: 'cannot_publish', details: { problems: ['no_matching_accounts'] } });
  });
});

describe('jobs that feed the app', () => {
  it('registers profiles, leaderboards and tasks in the nightly order', () => {
    const keys = app.get(JobRegistry).list().map((j) => j.key);
    expect(keys).toEqual(expect.arrayContaining(['profiles', 'leaderboards', 'tasks']));
  });

  it('writes the profile summaries the app reads, with suggestions toward open segment campaigns', async () => {
    // a campaign Alice is in and Bob is not: Bob is told what he lacks
    const { id, published } = await publish({
      eligibility: 'segment', tiers: [{ name: 'Volume', rewardPerUser: '1', maxWinners: 5, rule: tierRule('volume_usd_365d', 5000) }],
    });
    expect(published.statusCode, published.body).toBe(200);
    await run('profiles');

    const read = async (token: string) => (await flow.api('GET', '/me/profile-summary', token)).json().summary;
    const alice = ProfileSummary.parse(await read(fx.alice.token));
    expect(alice).toMatchObject({ size: 'fish', portfolio: '$1k–10k', activity: { transactions: '100–500', age: '1–2 years', months: '6–12' } });
    expect(alice.tags).toEqual(['Active trader', 'Degen', 'AI enthusiast']);
    expect(alice.categories).toEqual([{ key: 'l1', share: '60–70%' }, { key: 'meme', share: '20–30%' }, { key: 'ai', share: '10–20%' }]);
    expect(alice.suggestions.find((s) => s.campaignId === id)).toBeUndefined();
    expect(alice.timeline).toHaveLength(12);
    expect(alice.timeline!.at(-1)!.month).toBe(new Date().toISOString().slice(0, 7));
    expect(JSON.stringify(alice)).not.toMatch(/5000|3200/);

    const bob = ProfileSummary.parse(await read(fx.bob.token));
    expect(bob.suggestions).toContainEqual({ campaignId: id, metric: 'Volume (365d)', have: '$100–1k', need: '$5,000' });
    const carol = ProfileSummary.parse(await read(fx.carol.token));
    expect(carol).toMatchObject({ size: 'shrimp', tags: [] });
    // an account the analytics does not know yet stays "being prepared"
    expect(await read(fx.dave.token)).toBeNull();
  });

  it('fills metric leaderboards with app accounts only, and checks tasks', async () => {
    const board = await flow.api('PUT', '/admin/leaderboards/0', admin, {
      key: `swaps-${Date.now()}`, title: { tr: 'Swap', en: 'Swaps' }, kind: 'metric', metric: 'txtype.tx_count|swap|', enabled: true, position: 1,
    });
    expect(board.statusCode, board.body).toBe(200);
    madeBoards.push(board.json().id);
    const text = await flow.api('PUT', '/admin/leaderboards/0', admin, {
      key: `meme-${Date.now()}`, title: { tr: 'Meme', en: 'Meme' }, kind: 'metric', metric: 'category[meme].bought_usd', enabled: true, position: 2,
    });
    madeBoards.push(text.json().id);
    await run('leaderboards');
    const top = (await flow.api('GET', `/leaderboards/${board.json().id}`, fx.bob.token)).json();
    expect(top.top.map((r: { label: string; score: string }) => [r.label, r.score])).toEqual([['Alice Trader', '6'], ['Bobby', '5']]);
    expect(top.me).toEqual({ rank: 2, score: '5' });
    const meme = (await flow.api('GET', `/leaderboards/${text.json().id}`, fx.alice.token)).json();
    expect(meme.top.map((r: { label: string; score: string }) => [r.label, r.score])).toEqual([['Alice Trader', '600']]);

    const stats: Record<string, unknown> = {};
    await app.get(JobRegistry).get('tasks')!.run({ log: () => undefined, stats, cancelled: false });
    expect(stats).toMatchObject({ checked: 0, completed: 0 });
  });
});

describe('the jury', () => {
  it('reads and previews everything, saves nothing', async () => {
    const as = (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: object) => flow.api(method, url, jury, payload);
    const rule = { op: 'and', rules: [{ metric: 'tx_count', cmp: '>', value: 0 }] };
    answer = () => ({ query: 'tx_count > 0' });
    const { rows } = await pool.query("select id from core.campaigns where status = 'published' order by id desc limit 1");
    const campaign = Number(rows[0].id);
    for (const [method, url, payload] of [
      ['GET', '/admin/analytics/catalog'],
      ['POST', '/admin/analytics/rule/parse', { text: 'tx_count > 0' }],
      ['POST', '/admin/analytics/rule/format', { rule }],
      ['POST', '/admin/analytics/rule/nl', { text: 'active people' }],
      ['POST', '/admin/analytics/people/query', { rule }],
      ['POST', '/admin/analytics/people/group', { by: 'size_band' }],
      ['POST', `/admin/analytics/people/${fx.alice.personId}/explain`, { rule }],
      ['GET', '/admin/analytics/segments'],
      ['POST', '/admin/campaigns/0/audience/preview', { tiers: [{ name: 'a', rewardPerUser: '1', maxWinners: 1, rule }] }],
      ['GET', '/admin/stats'],
      ['GET', `/admin/campaigns/${campaign}/tracking`],
      ['GET', '/admin/leaderboards'],
      ['GET', `/admin/campaigns/${campaign}/tasks`],
      ['GET', '/admin/tasks/payouts'],
    ] as const) {
      const res = await as(method, url, payload);
      expect(res.statusCode, `${method} ${url}: ${res.body}`).toBe(200);
    }
    for (const [method, url] of [['PUT', '/admin/analytics/segments/0'], ['DELETE', '/admin/analytics/segments/1'], ['GET', '/admin/users'], ['GET', '/admin/wallet-owners']] as const) {
      const res = await as(method, url, method === 'PUT' ? { name: 'x', rule } : undefined);
      expect([res.statusCode, res.json()], `${method} ${url}`).toEqual([403, { code: 'read_only' }]);
    }
  });
});
