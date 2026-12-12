import { createHmac, generateKeyPairSync } from 'node:crypto';
import { createLocalJWKSet, exportJWK, jwtVerify } from 'jose';
import { describe, expect, it } from 'vitest';
import { BybitApi } from '../src/modules/exchanges/infrastructure/bybit.js';
import { CoinbaseApi } from '../src/modules/exchanges/infrastructure/coinbase.js';
import { OkxApi } from '../src/modules/exchanges/infrastructure/okx.js';

const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe('OKX adapter', () => {
  const creds = { apiKey: 'okx-key-123', apiSecret: 'okx-secret', passphrase: 'pp' };
  const fake = (perm: string, code = '0') => new OkxApi((async (url: string | URL | Request, init?: RequestInit) => {
    const h = init!.headers as Record<string, string>;
    const path = new URL(String(url)).pathname + new URL(String(url)).search;
    expect(h['OK-ACCESS-SIGN']).toBe(createHmac('sha256', 'okx-secret').update(`${h['OK-ACCESS-TIMESTAMP']}GET${path}`).digest('base64'));
    expect(h['OK-ACCESS-PASSPHRASE']).toBe('pp');
    return reply({ code, data: [{ perm }] });
  }) as typeof fetch);

  it('accepts read_only alone and refuses trade or withdraw rights, a wrong key or a missing passphrase', async () => {
    expect(await fake('read_only').verify(creds)).toEqual({ ok: true });
    expect(await fake('read_only,trade').verify(creds)).toEqual({ ok: false, reason: 'not_read_only' });
    expect(await fake('read_only,withdraw').verify(creds)).toEqual({ ok: false, reason: 'not_read_only' });
    expect(await fake('read_only', '50113').verify(creds)).toEqual({ ok: false, reason: 'invalid_key' });
    expect(await fake('read_only').verify({ ...creds, passphrase: undefined })).toEqual({ ok: false, reason: 'invalid_key' });
  });
});

describe('Bybit adapter', () => {
  const creds = { apiKey: 'bybit-key-1', apiSecret: 'bybit-secret' };
  const fake = (readOnly: number, retCode = 0) => new BybitApi((async (url: string | URL | Request, init?: RequestInit) => {
    const h = init!.headers as Record<string, string>;
    const qs = new URL(String(url)).search.slice(1);
    expect(h['X-BAPI-SIGN']).toBe(createHmac('sha256', 'bybit-secret').update(`${h['X-BAPI-TIMESTAMP']}bybit-key-1${h['X-BAPI-RECV-WINDOW']}${qs}`).digest('hex'));
    return reply({ retCode, result: { readOnly } });
  }) as typeof fetch);

  it('accepts a read-only key only', async () => {
    expect(await fake(1).verify(creds)).toEqual({ ok: true });
    expect(await fake(0).verify(creds)).toEqual({ ok: false, reason: 'not_read_only' });
    expect(await fake(1, 10003).verify(creds)).toEqual({ ok: false, reason: 'invalid_key' });
  });
});

describe('Coinbase adapter', () => {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const pem = privateKey.export({ type: 'sec1', format: 'pem' }).toString();
  const keyName = 'organizations/org-1/apiKeys/key-1';
  const fake = (perms: object) => new CoinbaseApi((async (url: string | URL | Request, init?: RequestInit) => {
    const token = String((init!.headers as Record<string, string>)['Authorization']).replace('Bearer ', '');
    const jwk = { ...(await exportJWK(publicKey)), kid: keyName, alg: 'ES256' };
    const { payload } = await jwtVerify(token, createLocalJWKSet({ keys: [jwk] }));
    expect(payload).toMatchObject({ sub: keyName, iss: 'cdp', uri: `GET api.coinbase.com${new URL(String(url)).pathname}` });
    return reply(perms);
  }) as typeof fetch);

  it('signs each request with the key and accepts a view-only key only', async () => {
    const creds = { apiKey: keyName, apiSecret: pem.replace(/\n/g, '\\n') }; // pasted with literal \n
    expect(await fake({ can_view: true, can_trade: false, can_transfer: false }).verify(creds)).toEqual({ ok: true });
    expect(await fake({ can_view: true, can_trade: true, can_transfer: false }).verify(creds)).toEqual({ ok: false, reason: 'not_read_only' });
    expect(await fake({ can_view: true, can_trade: false, can_transfer: true }).verify(creds)).toEqual({ ok: false, reason: 'not_read_only' });
    expect(await fake({ can_view: true }).verify({ apiKey: keyName, apiSecret: 'not a key at all' })).toEqual({ ok: false, reason: 'invalid_key' });
  });
});

describe('trade days from each exchange', () => {
  const t = Date.UTC(2026, 9, 1, 12);
  const json = (body: unknown) => new Response(JSON.stringify(body));

  it('OKX: fills by instrument, side and millisecond timestamp; non-dollar quotes count without volume', async () => {
    const okx = new OkxApi((async (url: string | URL | Request) => {
      const path = new URL(String(url)).pathname;
      if (path.endsWith('/account/balance')) return json({ code: '0', data: [{ details: [{ eq: '1' }] }] });
      return json({ code: '0', data: [
        { instId: 'FET-USDT', side: 'buy', fillSz: '10', fillPx: '1.5', billId: '2', ts: String(t) },
        { instId: 'FET-BTC', side: 'sell', fillSz: '1', fillPx: '0.0001', billId: '1', ts: String(t) },
      ] });
    }) as typeof fetch);
    const s = await okx.summarize({ apiKey: 'k', apiSecret: 's', passphrase: 'p' });
    expect(s.days).toEqual([
      { day: '2026-10-01', asset: 'FET', side: 'buy', trades: 1, volumeUsd: 15 },
      { day: '2026-10-01', asset: 'FET', side: 'sell', trades: 1, volumeUsd: 0 },
    ]);
  });

  it('Bybit: the quote is stripped from the symbol and the side read case-blind', async () => {
    let calls = 0;
    const bybit = new BybitApi((async (url: string | URL | Request) => {
      const path = new URL(String(url)).pathname;
      if (path.endsWith('/wallet-balance')) return json({ retCode: 0, result: { list: [{ coin: [] }] } });
      calls += 1;
      return json({ retCode: 0, result: { list: calls === 1 ? [{ symbol: 'FETUSDT', side: 'Buy', execValue: '30', execTime: String(t) }] : [], nextPageCursor: '' } });
    }) as typeof fetch, () => t + 1000);
    const s = await bybit.summarize({ apiKey: 'k', apiSecret: 's' });
    expect(s.days).toEqual([{ day: '2026-10-01', asset: 'FET', side: 'buy', trades: 1, volumeUsd: 30 }]);
  });
});
