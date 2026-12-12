import { createHmac } from 'node:crypto';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import { TradeDayTally } from '../domain/trade-days.js';
import type { Credentials, ExchangeApi, Summary, Verdict } from '../ports/exchange-ports.js';

const BASE = 'https://www.okx.com';
const MAX_PAGES = 30;
const QUOTES = new Set(['USDT', 'USDC', 'USD']);

/**
 * OKX v5, read-only. The key needs its passphrase. Spot fills cover the last three months, the longest OKX keeps
 * through this API. Response shapes follow OKX's public docs; to be confirmed once with a real key (BEKLEYENLER.md).
 */
export class OkxApi implements ExchangeApi {
  constructor(private readonly fetcher: typeof fetch = fetch) {}

  private async get(path: string, c: Credentials): Promise<{ status: number; code: string | null; data: unknown[] }> {
    if (!c.passphrase) return { status: 401, code: 'no_passphrase', data: [] };
    const ts = new Date().toISOString();
    const sign = createHmac('sha256', c.apiSecret).update(`${ts}GET${path}`).digest('base64');
    const res = await this.fetcher(`${BASE}${path}`, {
      headers: { 'OK-ACCESS-KEY': c.apiKey, 'OK-ACCESS-SIGN': sign, 'OK-ACCESS-TIMESTAMP': ts, 'OK-ACCESS-PASSPHRASE': c.passphrase },
      signal: AbortSignal.timeout(10_000),
    });
    const body = (await res.json().catch(() => null)) as { code?: string; data?: unknown[] } | null;
    return { status: res.status, code: body?.code ?? null, data: Array.isArray(body?.data) ? body!.data : [] };
  }

  async verify(c: Credentials): Promise<Verdict> {
    const r = await this.get('/api/v5/account/config', c);
    if (r.status === 401 || (r.code !== null && r.code !== '0')) return { ok: false, reason: 'invalid_key' };
    if (r.status >= 500) throw new DomainError('unavailable', 'exchange_unreachable');
    const perm = String((r.data[0] as { perm?: string } | undefined)?.perm ?? '');
    const powers = perm.split(',').map((p) => p.trim()).filter(Boolean);
    if (!powers.includes('read_only')) return { ok: false, reason: 'invalid_key' };
    return powers.some((p) => p !== 'read_only') ? { ok: false, reason: 'not_read_only' } : { ok: true };
  }

  async summarize(c: Credentials): Promise<Summary> {
    const balance = await this.get('/api/v5/account/balance', c);
    if (balance.status >= 400 || balance.code !== '0') throw new DomainError('unavailable', 'exchange_unreachable');
    const details = ((balance.data[0] as { details?: { eq?: string }[] } | undefined)?.details ?? []);
    let tradeCount = 0;
    let volume = 0;
    let after = '';
    const days = new TradeDayTally();
    for (let page = 0; page < MAX_PAGES; page++) {
      const r = await this.get(`/api/v5/trade/fills-history?instType=SPOT&limit=100${after ? `&after=${after}` : ''}`, c);
      if (r.code !== '0' || r.data.length === 0) break;
      for (const f of r.data as { instId: string; fillSz: string; fillPx: string; billId: string; side?: string; ts?: string }[]) {
        tradeCount += 1;
        const [base = '', quote = ''] = f.instId.split('-');
        const usd = QUOTES.has(quote) ? Number(f.fillSz) * Number(f.fillPx) || 0 : null;
        if (usd !== null) volume += usd;
        days.add(Number(f.ts), base, f.side ?? '', usd);
        after = f.billId;
      }
      if (r.data.length < 100) break;
    }
    return { tradeCount, volumeUsd365d: Math.round(volume), assets: details.filter((d) => Number(d.eq) > 0).length, days: days.rows() };
  }
}
