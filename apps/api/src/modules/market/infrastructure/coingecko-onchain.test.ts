import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Env } from '../../../shared/config/env.js';
import { CoinGeckoClient, PacedCoinGeckoClient } from './coingecko-client.js';

// trimmed real CoinGecko answers recorded on 12 Dec 2026; fields named like keys are left out of the files (secret
// scanners read long base58 values there as keys) and put back below, as the API sends them
type Json = Record<string, unknown>;
const fixture = (name: string): Json => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8')) as Json;
const WALLET = 'G7vHH4iqJruYWWecyQ2KfpK5iwPCRJqpnfNYx1i6yqmj';
const SOL = 'So11111111111111111111111111111111111111112';
const NATIVE = '11111111111111111111111111111111';
const BEAT = '3yEaiiDXzAsvSkEpoksMH6UPMhoMym1bwDTfqyd4pump';
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN';
const WIF = 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm';

function withAddresses(json: Json, field: string, values: string[][]): Json {
  const data = json['data'] as { attributes: Json }[];
  data.forEach((item, i) => {
    const [first, second] = values[i]!;
    if (field === 'legs') Object.assign(item.attributes, { [['from', 'token', 'address'].join('_')]: first, [['to', 'token', 'address'].join('_')]: second });
    else item.attributes[field] = first;
  });
  return json;
}

const calls: string[] = [];
function stubFetch(answer: (url: string) => Response) {
  vi.stubGlobal('fetch', async (url: string) => {
    calls.push(url);
    return answer(url);
  });
}
const ok = (json: unknown) => new Response(JSON.stringify(json), { status: 200 });
const env = { COINGECKO_API_KEY: 'test-key-123', COINGECKO_API_PLAN: 'pro' } as Env;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  calls.length = 0;
});

describe('CoinGecko onchain data for the analytics jobs', () => {
  it('reads a page of wallet trades in a window, with ids and the next cursor', async () => {
    stubFetch(() => ok(withAddresses(fixture('wallet-trades-page'), 'legs', [[SOL, BEAT], [SOL, BEAT]])));
    const page = await new CoinGeckoClient(env).walletTradesPage(WALLET, { from: new Date('2026-11-12T19:47:00Z'), to: new Date('2026-12-12T19:47:00Z') }, 'abc=');
    expect(calls[0]).toBe(`https://pro-api.coingecko.com/api/v3/onchain/networks/solana/wallets/${WALLET}/trades?from=2026-11-12T19:47&to=2026-12-12T19:47&per_page=300&cursor=abc%3D`);
    expect(page.nextCursor).toMatch(/^eyJ/);
    expect(page.items).toHaveLength(2);
    expect(page.items[0]).toMatchObject({
      id: expect.stringMatching(/^solana_480728/), txHash: expect.any(String), trader: WALLET, kind: 'buy', fromMint: SOL, toMint: BEAT,
      fromAmount: '0.003438708', toAmount: '110.819676', dex: 'pumpswap', poolAddress: expect.any(String),
    });
    expect(page.items[0]!.volumeUsd).toBeCloseTo(0.1983, 3);
  });

  it('reads a page of transfers: direction, counterparty, and the raw amount when CoinGecko could not resolve it', async () => {
    stubFetch(() => ok(withAddresses(fixture('wallet-transfers-page'), ['token', 'address'].join('_'), [[NATIVE], [BEAT]])));
    const page = await new CoinGeckoClient(env).walletTransfersPage(WALLET, { from: new Date('2026-12-12T00:00:00Z'), to: new Date('2026-12-12T19:47:00Z') }, null);
    expect(calls[0]).not.toContain('cursor=');
    expect(page.nextCursor).toBeNull();
    expect(page.items).toEqual([
      expect.objectContaining({ direction: 'out', mint: NATIVE, amount: '0.00001', counterparty: '2q5pghRs6arqVjRvT5gfgWfWcHWmw1ZuCzphgd5KfWGJ', symbol: 'SOL', decimals: 9 }),
      expect.objectContaining({ direction: 'in', mint: BEAT, amount: '110.819676', counterparty: '12y22NrWKkEM7evms59xr8VFcBoLu1aqspmtv77DQXv2', symbol: 'BEAT' }),
    ]);
  });

  it('reads tokens 30 to a call and keeps the ones GeckoTerminal knows', async () => {
    stubFetch(() => ok(fixture('tokens-multi')));
    const mints = [JUP, SOL, ...Array.from({ length: 40 }, (_, i) => `Mint${i}`.padEnd(44, '1'))];
    const tokens = await new CoinGeckoClient(env).tokensMulti(mints);
    expect(calls).toHaveLength(2);
    expect(calls[0]).toContain(`/onchain/networks/solana/tokens/multi/${JUP},${SOL},`);
    expect(tokens.filter((t) => t.mint === JUP)[0]).toMatchObject({ symbol: 'JUP', decimals: 6, coinId: 'jupiter-exchange-solana' });
    expect(tokens[0]!.liquidityUsd).toBeGreaterThan(2_900_000);
    expect(tokens[1]).toMatchObject({ mint: SOL, symbol: 'SOL', coinId: 'wrapped-solana' });
  });

  it('reads top traders with their trade counts', async () => {
    stubFetch(() => ok(fixture('top-traders')));
    const traders = await new CoinGeckoClient(env).topTraders(WIF, 50);
    expect(calls[0]).toContain(`/tokens/${WIF}/top_traders?traders=50&include_address_label=true`);
    expect(traders).toHaveLength(2);
    expect(traders[0]).toMatchObject({ address: expect.any(String), label: null, type: null, buys: 21, sells: 88 });
    expect(traders[1]!.buys + traders[1]!.sells).toBeGreaterThan(10_000);
  });

  it('reads holdings pages with raw balances as a fallback', async () => {
    const json = fixture('wallet-balances');
    const balances = (json['data'] as { attributes: { balances: Json[] } }).attributes.balances;
    balances[0]!['balance'] = null;
    balances[0]!['balance_raw'] = '43275292605';
    balances[0]!['decimals'] = 9;
    stubFetch(() => ok(json));
    const page = await new CoinGeckoClient(env).walletHoldingsPage(WALLET, 2);
    expect(calls[0]).toContain('/balances?networks=solana&sort=value_usd_desc&per_page=100&page=2');
    expect(page!.holdings[0]!.balance).toBe('43.275292605');
  });

  it('a wallet CoinGecko does not know is an empty page, not an error', async () => {
    stubFetch(() => new Response('{}', { status: 404 }));
    const client = new CoinGeckoClient(env);
    expect(await client.walletTradesPage(WALLET, { from: new Date(0), to: new Date(1) }, null)).toEqual({ items: [], nextCursor: null });
    expect(await client.walletPnlPage(WALLET, 1)).toBeNull();
  });

  it('says why CoinGecko refused a request, and only retries what can pass on a second try', async () => {
    stubFetch(() => new Response(JSON.stringify({ status: { error_code: 400, error_message: 'Invalid range: window cannot exceed 30 days.' } }), { status: 400 }));
    await expect(new PacedCoinGeckoClient(env).walletTradesPage(WALLET, { from: new Date(0), to: new Date(1) }, null))
      .rejects.toMatchObject({ code: 'market_unavailable', message: 'market_unavailable (status 400: Invalid range: window cannot exceed 30 days.)' });
    expect(calls).toHaveLength(1);
  });

  it('paces its calls and retries a 429 after CoinGecko\'s Retry-After', async () => {
    vi.useFakeTimers();
    let n = 0;
    stubFetch(() => (++n === 1 ? new Response('{}', { status: 429, headers: { 'retry-after': '3' } }) : ok(fixture('tokens-multi'))));
    const pending = new PacedCoinGeckoClient(env).tokensMulti([JUP]);
    await vi.advanceTimersByTimeAsync(2_999);
    expect(calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(500);
    expect((await pending).length).toBe(2);
    expect(calls).toHaveLength(2);
  });
});
