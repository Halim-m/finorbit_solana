import { createPrivateKey, randomBytes } from 'node:crypto';
import { SignJWT } from 'jose';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import { TradeDayTally } from '../domain/trade-days.js';
import type { Credentials, ExchangeApi, Summary, Verdict } from '../ports/exchange-ports.js';

const HOST = 'api.coinbase.com';
const MAX_PAGES = 40;
const YEAR = 365 * 86_400_000;

/**
 * Coinbase Advanced Trade with a CDP key: the key name and its EC private key, signed as a short JWT per request.
 * Response shapes follow Coinbase's public docs; to be confirmed once with a real key (BEKLEYENLER.md).
 */
export class CoinbaseApi implements ExchangeApi {
  constructor(private readonly fetcher: typeof fetch = fetch, private readonly now: () => number = Date.now) {}

  private async get(path: string, c: Credentials): Promise<{ status: number; body: Record<string, unknown> }> {
    let key;
    try {
      // pasted keys often carry literal "\n"
      key = createPrivateKey(c.apiSecret.replace(/\\n/g, '\n'));
    } catch {
      return { status: 401, body: {} };
    }
    const nowSec = Math.floor(this.now() / 1000);
    const jwt = await new SignJWT({ sub: c.apiKey, iss: 'cdp', uri: `GET ${HOST}${path.split('?')[0]}` })
      .setProtectedHeader({ alg: 'ES256', kid: c.apiKey, nonce: randomBytes(16).toString('hex') })
      .setNotBefore(nowSec).setExpirationTime(nowSec + 120).sign(key);
    const res = await this.fetcher(`https://${HOST}${path}`, { headers: { Authorization: `Bearer ${jwt}` }, signal: AbortSignal.timeout(10_000) });
    return { status: res.status, body: ((await res.json().catch(() => null)) as Record<string, unknown> | null) ?? {} };
  }

  async verify(c: Credentials): Promise<Verdict> {
    const r = await this.get('/api/v3/brokerage/key_permissions', c);
    if (r.status === 401 || r.status === 403 || r.status === 400) return { ok: false, reason: 'invalid_key' };
    if (r.status >= 500) throw new DomainError('unavailable', 'exchange_unreachable');
    if (r.body['can_view'] !== true) return { ok: false, reason: 'invalid_key' };
    return r.body['can_trade'] === true || r.body['can_transfer'] === true ? { ok: false, reason: 'not_read_only' } : { ok: true };
  }

  async summarize(c: Credentials): Promise<Summary> {
    const accounts = await this.get('/api/v3/brokerage/accounts?limit=250', c);
    if (accounts.status >= 400) throw new DomainError('unavailable', 'exchange_unreachable');
    const held = ((accounts.body['accounts'] as { available_balance?: { value?: string } }[] | undefined) ?? [])
      .filter((a) => Number(a.available_balance?.value) > 0).length;
    let tradeCount = 0;
    let volume = 0;
    let cursor = '';
    const days = new TradeDayTally();
    const since = new Date(this.now() - YEAR).toISOString();
    for (let page = 0; page < MAX_PAGES; page++) {
      const r = await this.get(`/api/v3/brokerage/orders/historical/fills?limit=250&start_sequence_timestamp=${encodeURIComponent(since)}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`, c);
      if (r.status !== 200) break;
      for (const f of (r.body['fills'] as { size?: string; price?: string; product_id?: string; size_in_quote?: boolean; side?: string; trade_time?: string }[] | undefined) ?? []) {
        tradeCount += 1;
        const [base = '', quote = ''] = (f.product_id ?? '').split('-');
        const usd = ['USD', 'USDC', 'USDT'].includes(quote) ? (f.size_in_quote ? Number(f.size) || 0 : (Number(f.size) * Number(f.price)) || 0) : null;
        if (usd !== null) volume += usd;
        days.add(Date.parse(f.trade_time ?? ''), base, f.side ?? '', usd);
      }
      cursor = String(r.body['cursor'] ?? '');
      if (!cursor) break;
    }
    return { tradeCount, volumeUsd365d: Math.round(volume), assets: held, days: days.rows() };
  }
}
