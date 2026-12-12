import { createHmac } from 'node:crypto';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import { TradeDayTally } from '../domain/trade-days.js';
import type { Credentials, ExchangeApi, Summary, Verdict } from '../ports/exchange-ports.js';

const BASE = 'https://api.bybit.com';
const WEEK = 7 * 86_400_000;
const WEEKS = 52;

/**
 * Bybit v5, read-only. Spot executions are asked for one week at a time (the API's longest window) over the
 * last year. Response shapes follow Bybit's public docs; to be confirmed once with a real key (BEKLEYENLER.md).
 */
export class BybitApi implements ExchangeApi {
  constructor(private readonly fetcher: typeof fetch = fetch, private readonly now: () => number = Date.now) {}

  private async get(path: string, query: Record<string, string>, c: Credentials): Promise<{ status: number; retCode: number | null; result: Record<string, unknown> }> {
    const qs = new URLSearchParams(query).toString();
    const ts = String(this.now());
    const recv = '10000';
    const sign = createHmac('sha256', c.apiSecret).update(`${ts}${c.apiKey}${recv}${qs}`).digest('hex');
    const res = await this.fetcher(`${BASE}${path}?${qs}`, {
      headers: { 'X-BAPI-API-KEY': c.apiKey, 'X-BAPI-TIMESTAMP': ts, 'X-BAPI-RECV-WINDOW': recv, 'X-BAPI-SIGN': sign },
      signal: AbortSignal.timeout(10_000),
    });
    const body = (await res.json().catch(() => null)) as { retCode?: number; result?: Record<string, unknown> } | null;
    return { status: res.status, retCode: body?.retCode ?? null, result: body?.result ?? {} };
  }

  async verify(c: Credentials): Promise<Verdict> {
    const r = await this.get('/v5/user/query-api', {}, c);
    if (r.status === 401 || (r.retCode !== null && r.retCode !== 0)) return { ok: false, reason: 'invalid_key' };
    if (r.status >= 500) throw new DomainError('unavailable', 'exchange_unreachable');
    return Number(r.result['readOnly']) === 1 ? { ok: true } : { ok: false, reason: 'not_read_only' };
  }

  async summarize(c: Credentials): Promise<Summary> {
    const wallet = await this.get('/v5/account/wallet-balance', { accountType: 'UNIFIED' }, c);
    const coins = ((wallet.result['list'] as { coin?: { walletBalance?: string }[] }[] | undefined)?.[0]?.coin ?? []);
    let tradeCount = 0;
    let volume = 0;
    const end = this.now();
    const days = new TradeDayTally();
    for (let w = 0; w < WEEKS; w++) {
      let cursor = '';
      do {
        const q: Record<string, string> = { category: 'spot', limit: '100', startTime: String(end - (w + 1) * WEEK), endTime: String(end - w * WEEK) };
        if (cursor) q['cursor'] = cursor;
        const r = await this.get('/v5/execution/list', q, c);
        if (r.retCode !== 0) break;
        for (const e of (r.result['list'] as { execValue?: string; symbol?: string; side?: string; execTime?: string }[] | undefined) ?? []) {
          tradeCount += 1;
          const quote = /(USDT|USDC|USD)$/.exec(e.symbol ?? '');
          const usd = quote ? Number(e.execValue) || 0 : null;
          if (usd !== null) volume += usd;
          days.add(Number(e.execTime), quote ? (e.symbol ?? '').slice(0, -quote[1]!.length) : (e.symbol ?? ''), e.side ?? '', usd);
        }
        cursor = String(r.result['nextPageCursor'] ?? '');
      } while (cursor);
    }
    return { tradeCount, volumeUsd365d: Math.round(volume), assets: coins.filter((x) => Number(x.walletBalance) > 0).length, days: days.rows() };
  }
}
