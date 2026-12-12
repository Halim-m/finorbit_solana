import { createHmac } from 'node:crypto';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { EXCHANGE_APIS } from '../src/modules/exchanges/index.js';
import { BinanceApi } from '../src/modules/exchanges/infrastructure/binance.js';
import { DrizzleExchangeRepository } from '../src/modules/exchanges/infrastructure/drizzle-exchange-repository.js';
import { DbContext } from '../src/shared/db/transaction-context.js';
import { POOL } from '../src/shared/db/tokens.js';
import { createFlow } from './flow.js';
import { buildApp } from './support.js';

let app: NestFastifyApplication;
let pool: Pool;
const flow = createFlow(() => app, 'ex');
let admin: Awaited<ReturnType<typeof flow.newUser>>;
const SECRET = 'exchange-secret-of-at-least-32-characters!!';
const KEY = 'AKIAEXAMPLEKEY1234';

type Verdict = { ok: true } | { ok: false; reason: 'invalid_key' | 'not_read_only' };
let verdict: Verdict = { ok: true };
type Day = { day: string; asset: string; side: 'buy' | 'sell'; trades: number; volumeUsd: number };
const DAYS: Day[] = [
  { day: '2026-10-01', asset: 'FET', side: 'buy', trades: 3, volumeUsd: 420.5 },
  { day: '2026-10-02', asset: 'FET', side: 'sell', trades: 1, volumeUsd: 100 },
];
let summary: { tradeCount: number; volumeUsd365d: number; assets: number; days: Day[] } = { tradeCount: 137, volumeUsd365d: 52_000, assets: 6, days: DAYS };
const tradeDays = async (userId: number) =>
  (await pool.query('select day::text, asset, side, trades, volume_usd from core.exchange_trade_days where user_id = $1 order by day', [userId])).rows;
const api = { verify: async () => verdict, summarize: async () => summary };
const apis = { supported: () => ['binance'], forExchange: (n: string) => (n === 'binance' ? api : null) };

beforeAll(async () => {
  app = await buildApp(inject('databaseUrl'), { EXCHANGE_KEY_SECRET: SECRET }, [[EXCHANGE_APIS, apis]]);
  pool = app.get<Pool>(POOL);
  admin = await flow.newUser('admin@example.com');
});
afterAll(() => app.close());

describe('one exchange key, one account', () => {
  it('refuses a key that is already connected to another account', async () => {
    const first = await flow.newUser();
    const second = await flow.newUser();
    const key = { apiKey: 'SHARED-KEY-ABCDEF-0001' };
    expect((await connect(first.accessToken, key)).statusCode).toBe(201);
    expect((await connect(second.accessToken, key)).json()).toEqual({ code: 'key_in_use' });
    // connecting it again to the same account is fine
    expect((await connect(first.accessToken, key)).statusCode).toBe(201);
  });
});

const connect = (token: string, extra: object = {}) => flow.api('POST', '/exchanges', token, { exchange: 'binance', apiKey: KEY, apiSecret: 'the-secret-value-123456', ...extra });

describe('exchange connections', () => {
  it('connects a read-only key, keeps it sealed, shows ranges only, and forgets it on request', async () => {
    const who = await flow.newUser();
    const made = await connect(who.accessToken);
    expect(made.statusCode, made.body).toBe(201);
    expect(made.json()).toMatchObject({ exchange: 'binance', keyHint: '1234', status: 'connected', trades: '100–500', assets: 6, supported: true });
    expect(JSON.stringify(made.json())).not.toContain(KEY);
    expect((await flow.api('GET', '/exchanges', who.accessToken)).json()).toMatchObject({ supported: ['binance'], exchanges: [{ exchange: 'binance', trades: '100–500' }] });

    // stored sealed: neither the key nor the secret is readable in the table
    const row = (await pool.query('select sealed_key, sealed_secret from core.exchange_connections where user_id = $1', [who.user.id])).rows[0];
    expect(row.sealed_key).not.toContain(KEY);
    expect(row.sealed_secret).not.toContain('the-secret-value');

    // the analysis reads exact numbers; people never do
    const stats = (await flow.api('GET', '/admin/exchange-stats', admin.accessToken)).json().stats;
    expect(stats.find((s: { userId: number }) => s.userId === who.user.id)).toMatchObject({ exchange: 'binance', tradeCount: 137, volumeUsd365d: 52_000 });
    expect((await flow.api('GET', '/admin/exchange-stats', who.accessToken)).statusCode).toBe(403);

    // and the trading per day, asset and side, for its time windows
    const days = (await flow.api('GET', '/admin/exchange-trade-days', admin.accessToken)).json().days;
    expect(days.filter((d: { userId: number }) => d.userId === who.user.id)).toEqual(DAYS.map((d) => ({ userId: who.user.id, exchange: 'binance', ...d })));
    expect((await flow.api('GET', '/admin/exchange-trade-days', who.accessToken)).statusCode).toBe(403);

    // a sync replaces the days instead of adding to them
    summary = { tradeCount: 600, volumeUsd365d: 1, assets: 7, days: [{ day: '2026-10-05', asset: 'ETH', side: 'buy', trades: 2, volumeUsd: 1 }] };
    expect((await flow.api('POST', '/exchanges/binance/sync', who.accessToken)).json()).toMatchObject({ trades: '500–1000', assets: 7 });
    expect(await tradeDays(who.user.id)).toEqual([{ day: '2026-10-05', asset: 'ETH', side: 'buy', trades: 2, volume_usd: '1.00' }]);
    expect((await flow.api('DELETE', '/exchanges/binance', who.accessToken)).statusCode).toBe(204);
    expect((await flow.api('GET', '/exchanges', who.accessToken)).json().exchanges).toEqual([]);
    expect(await tradeDays(who.user.id)).toEqual([]);
    summary = { tradeCount: 137, volumeUsd365d: 52_000, assets: 6, days: DAYS };
  });

  it('refuses keys that can trade or withdraw, wrong keys and exchanges without an adapter; drops a key that gained powers', async () => {
    const who = await flow.newUser();
    verdict = { ok: false, reason: 'not_read_only' };
    const refused = await connect(who.accessToken);
    expect(refused.statusCode).toBe(403);
    expect(refused.json()).toEqual({ code: 'not_read_only' });
    expect((await pool.query('select count(*)::int as n from core.exchange_connections where user_id = $1', [who.user.id])).rows[0].n).toBe(0);
    verdict = { ok: false, reason: 'invalid_key' };
    expect((await connect(who.accessToken)).json()).toEqual({ code: 'invalid_key' });
    verdict = { ok: true };
    expect((await connect(who.accessToken, { exchange: 'okx' })).json()).toEqual({ code: 'exchange_not_supported' });
    expect((await flow.api('POST', '/exchanges', who.accessToken, { exchange: 'kraken', apiKey: KEY, apiSecret: 'the-secret-value-123456' })).statusCode).toBe(422);

    expect((await connect(who.accessToken)).statusCode).toBe(201);
    verdict = { ok: false, reason: 'not_read_only' };
    expect((await flow.api('POST', '/exchanges/binance/sync', who.accessToken)).json()).toEqual({ code: 'not_read_only' });
    expect((await flow.api('GET', '/exchanges', who.accessToken)).json().exchanges).toEqual([]);
    verdict = { ok: true };
  });

  it('erases the keys with the account', async () => {
    const who = await flow.newUser();
    await connect(who.accessToken);
    expect(await tradeDays(who.user.id)).toHaveLength(2);
    expect((await flow.api('DELETE', '/me', who.accessToken)).statusCode).toBe(204);
    expect((await pool.query('select count(*)::int as n from core.exchange_connections where user_id = $1', [who.user.id])).rows[0].n).toBe(0);
    expect(await tradeDays(who.user.id)).toEqual([]);
  });
});

describe('merging accounts', () => {
  it("moves the donor's trade days with its connections; on the same exchange the keeper's stay", async () => {
    const [from, into] = [await flow.newUser(), await flow.newUser()];
    const conn = (userId: number, exchange: string) =>
      pool.query(`insert into core.exchange_connections (user_id, exchange, key_hint, sealed_key, sealed_secret) values ($1, $2, 'x', 'k', 's')`, [userId, exchange]);
    const day = (userId: number, exchange: string, asset: string) =>
      pool.query(`insert into core.exchange_trade_days (user_id, exchange, day, asset, side, trades, volume_usd) values ($1, $2, '2026-10-01', $3, 'buy', 1, 1)`, [userId, exchange, asset]);
    await conn(from.user.id, 'binance');
    await conn(from.user.id, 'okx');
    await conn(into.user.id, 'binance');
    await day(from.user.id, 'binance', 'OLD');
    await day(from.user.id, 'okx', 'OKX');
    await day(into.user.id, 'binance', 'KEEP');
    await new DrizzleExchangeRepository(app.get(DbContext)).moveAccount(from.user.id, into.user.id);
    const rows = (await pool.query('select user_id, exchange, asset from core.exchange_trade_days where user_id = any($1) order by exchange, asset', [[from.user.id, into.user.id]])).rows;
    expect(rows).toEqual([
      { user_id: String(into.user.id), exchange: 'binance', asset: 'KEEP' },
      { user_id: String(into.user.id), exchange: 'okx', asset: 'OKX' },
    ]);
  });
});

describe('Binance adapter', () => {
  const fake = (restrictions: object, status = 200) => new BinanceApi((async (url: string | URL | Request) => {
    const u = new URL(String(url));
    const query = u.search.slice(1).replace(/&signature=.*$/, '');
    // the signature must be the HMAC of the query with the secret
    expect(u.searchParams.get('signature')).toBe(createHmac('sha256', 'sek').update(query).digest('hex'));
    return new Response(JSON.stringify(restrictions), { status });
  }) as typeof fetch);
  const creds = { apiKey: 'key-key-key', apiSecret: 'sek' };

  it('accepts read-only restrictions and refuses any trading, withdrawal or transfer power', async () => {
    expect(await fake({ enableReading: true, enableWithdrawals: false, enableSpotAndMarginTrading: false }).verify(creds)).toEqual({ ok: true });
    expect(await fake({ enableReading: true, enableSpotAndMarginTrading: true }).verify(creds)).toEqual({ ok: false, reason: 'not_read_only' });
    expect(await fake({ enableReading: true, enableWithdrawals: true }).verify(creds)).toEqual({ ok: false, reason: 'not_read_only' });
    // powers Binance added later are refused too, without anyone having to list them
    for (const power of ['enablePortfolioMarginTrading', 'enableFixApiTrade', 'enableSomethingNew', 'permitsAnythingElse']) {
      expect(await fake({ enableReading: true, [power]: true }).verify(creds), power).toEqual({ ok: false, reason: 'not_read_only' });
    }
    // what is not a power (an IP restriction, timestamps) does not matter
    expect(await fake({ enableReading: true, ipRestrict: true, createTime: 1 }).verify(creds)).toEqual({ ok: true });
    expect(await fake({ enableReading: true, enableFutures: true }).verify(creds)).toEqual({ ok: false, reason: 'not_read_only' });
    expect(await fake({ code: -2015 }, 401).verify(creds)).toEqual({ ok: false, reason: 'invalid_key' });
  });

  it('breaks trades down per UTC day, asset and side', async () => {
    const t = Date.UTC(2026, 9, 1, 23, 30);
    const binance = new BinanceApi((async (url: string | URL | Request) => {
      const u = new URL(String(url));
      if (u.pathname === '/api/v3/account') return new Response(JSON.stringify({ balances: [{ asset: 'FET', free: '10', locked: '0' }] }));
      return new Response(JSON.stringify([
        { time: t, quoteQty: '100', isBuyer: true },
        { time: t + 1000, quoteQty: '50.5', isBuyer: true },
        { time: t + 3_600_000, quoteQty: '20', isBuyer: false },
      ]));
    }) as typeof fetch);
    const s = await binance.summarize({ apiKey: 'key-key-key', apiSecret: 'sek' });
    expect(s.tradeCount).toBe(3);
    expect(s.days).toEqual([
      { day: '2026-10-01', asset: 'FET', side: 'buy', trades: 2, volumeUsd: 150.5 },
      { day: '2026-10-02', asset: 'FET', side: 'sell', trades: 1, volumeUsd: 20 },
    ]);
  });
});
