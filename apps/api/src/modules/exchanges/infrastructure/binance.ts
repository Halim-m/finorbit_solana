import { createHmac } from 'node:crypto';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import { TradeDayTally } from '../domain/trade-days.js';
import type { Credentials, ExchangeApi, Summary, Verdict } from '../ports/exchange-ports.js';

const BASE = 'https://api.binance.com';
const MAX_SYMBOLS = 40;
const YEAR = 365 * 86_400_000;

/**
 * Binance spot, read-only. The response shapes follow Binance's public docs and are read defensively;
 * they are to be confirmed once with a real read-only key (see BEKLEYENLER.md).
 */
export class BinanceApi implements ExchangeApi {
  constructor(private readonly fetcher: typeof fetch = fetch) {}

  private async signed(path: string, credentials: Credentials, params: Record<string, string> = {}): Promise<{ status: number; body: unknown }> {
    const query = new URLSearchParams({ ...params, timestamp: String(Date.now()), recvWindow: '10000' }).toString();
    const signature = createHmac('sha256', credentials.apiSecret).update(query).digest('hex');
    const res = await this.fetcher(`${BASE}${path}?${query}&signature=${signature}`, { headers: { 'X-MBX-APIKEY': credentials.apiKey }, signal: AbortSignal.timeout(10_000) });
    return { status: res.status, body: await res.json().catch(() => null) };
  }

  async verify(credentials: Credentials): Promise<Verdict> {
    const { status, body } = await this.signed('/sapi/v1/account/apiRestrictions', credentials);
    if (status === 401 || status === 400 || status === 403) return { ok: false, reason: 'invalid_key' };
    if (status >= 500 || !body || typeof body !== 'object') throw new DomainError('unavailable', 'exchange_unreachable');
    const r = body as Record<string, boolean | undefined>;
    if (r['enableReading'] === false) return { ok: false, reason: 'invalid_key' };
    // read-only means every power Binance reports is off except reading: one it adds later (as it did with portfolio
    // margin and FIX trading) is refused until someone looks, instead of slipping past a list of known ones
    const power = /^(enable|permits)/;
    return Object.entries(r).some(([k, v]) => power.test(k) && k !== 'enableReading' && v === true)
      ? { ok: false, reason: 'not_read_only' }
      : { ok: true };
  }

  async summarize(credentials: Credentials): Promise<Summary> {
    const account = await this.signed('/api/v3/account', credentials);
    if (account.status >= 400 || !account.body) throw new DomainError('unavailable', 'exchange_unreachable');
    const balances = ((account.body as { balances?: { asset: string; free: string; locked: string }[] }).balances ?? [])
      .filter((b) => Number(b.free) + Number(b.locked) > 0);
    let tradeCount = 0;
    let volume = 0;
    const since = Date.now() - YEAR;
    const days = new TradeDayTally();
    for (const b of balances.filter((x) => x.asset !== 'USDT').slice(0, MAX_SYMBOLS)) {
      const res = await this.signed('/api/v3/myTrades', credentials, { symbol: `${b.asset}USDT`, limit: '1000' });
      if (res.status !== 200 || !Array.isArray(res.body)) continue; // a pair that does not exist is not an error
      for (const t of res.body as { time: number; quoteQty: string; isBuyer?: boolean }[]) {
        tradeCount += 1;
        if (t.time >= since) volume += Number(t.quoteQty) || 0;
        days.add(t.time, b.asset, t.isBuyer ? 'buy' : 'sell', Number(t.quoteQty));
      }
    }
    return { tradeCount, volumeUsd365d: Math.round(volume), assets: balances.length, days: days.rows() };
  }
}
