import { Inject, Injectable, Logger } from '@nestjs/common';
import { ENV, type Env } from '../../../shared/config/env.js';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import { decimalString, type CoinInfo, type Holder, type OnchainToken, type OnchainTokenInfo, type Pool, type PoolToken, type Trade, type WalletBalances, type WalletPnl } from '../domain/market.js';
import type { MarketData } from '../ports/market-ports.js';

const TIMEOUT_MS = 6_000;
const PRICE_TTL = 60_000;
const POOL_TTL = 120_000;
const INFO_TTL = 600_000;
const FAILURE_TTL = 15_000;
const MAX_ENTRIES = 2_000;

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null);
const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};
const usd = (v: unknown): number | null => num(obj(v)['usd']);
/** "solana_<address>" → "<address>". */
const stripNetwork = (id: unknown): string => String(id ?? '').replace(/^solana_/, '');

/** GeckoTerminal's "yes" / "no" (anything else, e.g. "unknown", is not known). */
const yesNo = (v: unknown): boolean | null => (v === 'yes' || v === true ? true : v === 'no' || v === false ? false : null);
function scoreDetails(v: unknown): OnchainTokenInfo['gtScoreDetails'] {
  const d = obj(v);
  const parts = { pool: num(d['pool']), transaction: num(d['transaction']), creation: num(d['creation']), info: num(d['info']), holders: num(d['holders']) };
  return Object.values(parts).every((n) => n !== null) ? (parts as NonNullable<OnchainTokenInfo['gtScoreDetails']>) : null;
}
function trades(v: unknown): Pool['trades24h'] {
  const t = obj(v);
  const [buys, sells, buyers, sellers] = [num(t['buys']), num(t['sells']), num(t['buyers']), num(t['sellers'])];
  return buys === null || sells === null ? null : { buys, sells, buyers: buyers ?? 0, sellers: sellers ?? 0 };
}

/** A JSON:API trade list, newest first. */
function tradeList(json: unknown, pool: string | null): Trade[] {
  return arr(obj(json)['data']).map((item) => {
    const a = obj(obj(item)['attributes']);
    return {
      txHash: String(a['tx_hash'] ?? ''),
      at: String(a['block_timestamp'] ?? ''),
      trader: String(a['tx_from_address'] ?? ''),
      kind: a['kind'] === 'sell' ? ('sell' as const) : ('buy' as const),
      fromMint: String(a['from_token_address'] ?? ''),
      toMint: String(a['to_token_address'] ?? ''),
      fromAmount: String(a['from_token_amount'] ?? '0'),
      toAmount: String(a['to_token_amount'] ?? '0'),
      volumeUsd: num(a['volume_in_usd']),
      poolAddress: str(a['pool_address']) ?? pool,
      dex: str(a['pool_dex']),
    };
  }).filter((t) => t.txHash !== '' && t.trader !== '').sort((x, y) => y.at.localeCompare(x.at));
}

class NotFound extends Error {}

/**
 * CoinGecko's REST API (Pro: pro-api.coingecko.com + x-cg-pro-api-key; Demo: api.coingecko.com + x-cg-demo-api-key).
 * Answers are cached in memory (prices a minute, pools two, coin info ten), concurrent identical requests share one
 * call, and a failure is remembered briefly so an outage is not hammered. The key never leaves this process.
 */
@Injectable()
export class CoinGeckoClient implements MarketData {
  private readonly logger = new Logger('CoinGecko');
  private readonly cache = new Map<string, { until: number; value: Promise<unknown> }>();
  private readonly base: string;
  private readonly header: string;

  constructor(@Inject(ENV) private readonly env: Env) {
    const pro = env.COINGECKO_API_PLAN === 'pro';
    this.base = pro ? 'https://pro-api.coingecko.com/api/v3' : 'https://api.coingecko.com/api/v3';
    this.header = pro ? 'x-cg-pro-api-key' : 'x-cg-demo-api-key';
  }

  private get(path: string, ttl: number): Promise<unknown> {
    const now = Date.now();
    const hit = this.cache.get(path);
    if (hit && hit.until > now) return hit.value;
    if (this.cache.size >= MAX_ENTRIES) {
      for (const [key, entry] of this.cache) if (entry.until <= now) this.cache.delete(key);
      if (this.cache.size >= MAX_ENTRIES) this.cache.clear();
    }
    const value = this.fetch(path);
    this.cache.set(path, { until: now + ttl, value });
    // a "not found" is an answer and stays cached; any other failure only briefly
    value.catch((e: unknown) => {
      if (!(e instanceof NotFound)) this.cache.set(path, { until: Date.now() + FAILURE_TTL, value });
    });
    return value;
  }

  private async fetch(path: string): Promise<unknown> {
    const key = this.env.COINGECKO_API_KEY;
    if (!key) throw new DomainError('unavailable', 'market_unavailable');
    let response: Response;
    try {
      response = await fetch(`${this.base}${path}`, {
        headers: { accept: 'application/json', [this.header]: key },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (e) {
      this.logger.warn(`request failed: ${path.split('?')[0]} (${(e as Error).name})`);
      throw new DomainError('unavailable', 'market_unavailable');
    }
    if (response.status === 404) throw new NotFound(path);
    if (!response.ok) {
      this.logger.warn(`status ${response.status}: ${path.split('?')[0]}`);
      throw new DomainError('unavailable', 'market_unavailable');
    }
    return response.json();
  }

  /** Not found → null; everything else propagates. */
  private async maybe<T>(path: string, ttl: number, map: (json: unknown) => T): Promise<T | null> {
    try {
      return map(await this.get(path, ttl));
    } catch (e) {
      if (e instanceof NotFound) return null;
      throw e;
    }
  }

  coin(id: string): Promise<CoinInfo | null> {
    const q = 'localization=true&tickers=false&market_data=true&community_data=false&developer_data=false&sparkline=true';
    return this.maybe(`/coins/${encodeURIComponent(id)}?${q}`, INFO_TTL, (json) => {
      const d = obj(json);
      const md = obj(d['market_data']);
      const links = obj(d['links']);
      const description = obj(d['description']);
      const platforms = obj(d['platforms']);
      return {
        id: String(d['id']),
        symbol: String(d['symbol'] ?? ''),
        name: String(d['name'] ?? ''),
        description: { en: str(description['en']) ?? '', tr: str(description['tr']) ?? '' },
        categories: arr(d['categories']).filter((c): c is string => typeof c === 'string' && c.trim() !== ''),
        imageUrl: str(obj(d['image'])['large']),
        homepage: arr(links['homepage']).map(str).find((u) => u !== null) ?? null,
        twitter: str(links['twitter_screen_name']),
        genesisDate: str(d['genesis_date']),
        marketCapRank: num(d['market_cap_rank']),
        priceUsd: usd(md['current_price']),
        change24hPct: num(md['price_change_percentage_24h']),
        marketCapUsd: usd(md['market_cap']) || null,
        fdvUsd: usd(md['fully_diluted_valuation']) || null,
        volume24hUsd: usd(md['total_volume']),
        athUsd: usd(md['ath']),
        athDate: str(obj(md['ath_date'])['usd']),
        athChangePct: usd(md['ath_change_percentage']),
        change7dPct: num(md['price_change_percentage_7d']),
        change30dPct: num(md['price_change_percentage_30d']),
        circulatingSupply: num(md['circulating_supply']),
        maxSupply: num(md['max_supply']),
        totalSupply: num(md['total_supply']),
        assetPlatformId: str(d['asset_platform_id']),
        solanaMint: str(platforms['solana']),
        sparkline7d: arr(obj(md['sparkline_7d'])['price']).map(num).filter((n): n is number => n !== null),
      };
    });
  }

  token(mint: string): Promise<OnchainToken | null> {
    return this.maybe(`/onchain/networks/solana/tokens/${mint}`, PRICE_TTL, (json) => {
      const a = obj(obj(obj(json)['data'])['attributes']);
      return {
        mint: String(a['address'] ?? mint),
        name: String(a['name'] ?? ''),
        symbol: String(a['symbol'] ?? ''),
        decimals: num(a['decimals']) ?? 0,
        imageUrl: str(a['image_url']) && !String(a['image_url']).includes('missing') ? str(a['image_url']) : null,
        coinId: str(a['coingecko_coin_id']),
        priceUsd: num(a['price_usd']),
        fdvUsd: num(a['fdv_usd']),
        marketCapUsd: num(a['market_cap_usd']),
        volume24hUsd: num(obj(a['volume_usd'])['h24']),
        liquidityUsd: num(a['total_reserve_in_usd']),
      };
    });
  }

  tokenInfo(mint: string): Promise<OnchainTokenInfo | null> {
    return this.maybe(`/onchain/networks/solana/tokens/${mint}/info`, INFO_TTL, (json) => {
      const a = obj(obj(obj(json)['data'])['attributes']);
      const holders = obj(a['holders']);
      return {
        mint,
        description: str(a['description']) ?? '',
        categories: arr(a['categories']).filter((c): c is string => typeof c === 'string' && c.trim() !== ''),
        websites: arr(a['websites']).map(str).filter((u): u is string => u !== null),
        twitter: str(a['twitter_handle'])?.split('/')[0] ?? null,
        imageUrl: str(obj(a['image'])['large']) ?? str(a['image_url']),
        holdersCount: num(holders['count']),
        top10Pct: num(obj(holders['distribution_percentage'])['top_10']),
        gtScore: num(a['gt_score']),
        gtScoreDetails: scoreDetails(a['gt_score_details']),
        gtVerified: a['gt_verified'] === true,
        mintAuthority: yesNo(a['mint_authority']),
        freezeAuthority: yesNo(a['freeze_authority']),
        honeypot: yesNo(a['is_honeypot']),
        developerHoldingPct: num(a['developer_holding_percentage']),
      };
    });
  }

  async tokenPools(mint: string): Promise<Pool[]> {
    return (await this.maybe(`/onchain/networks/solana/tokens/${mint}/pools?include=dex,base_token`, POOL_TTL, (json) => this.pools(json))) ?? [];
  }

  async tokenPrices(mints: string[]): Promise<Map<string, string>> {
    const prices = new Map<string, string>();
    const unique = [...new Set(mints)];
    // CoinGecko takes up to 30 addresses per call
    for (let i = 0; i < unique.length; i += 30) {
      const batch = unique.slice(i, i + 30);
      const json = await this.maybe(`/onchain/simple/networks/solana/token_price/${batch.join(',')}`, PRICE_TTL, (j) => j);
      const found = obj(obj(obj(obj(json)['data'])['attributes'])['token_prices']);
      for (const mint of batch) {
        const raw = found[mint];
        if (raw === null || raw === undefined) continue;
        try {
          prices.set(mint, decimalString(raw as string | number));
        } catch {
          // an unparsable price is treated as no price
        }
      }
    }
    return prices;
  }

  async topHolders(mint: string): Promise<Holder[]> {
    const json = await this.maybe(`/onchain/networks/solana/tokens/${mint}/top_holders`, INFO_TTL, (j) => j);
    return arr(obj(obj(obj(json)['data'])['attributes'])['holders']).map((h) => {
      const r = obj(h);
      return {
        rank: num(r['rank']) ?? 0,
        address: String(r['address'] ?? ''),
        label: str(r['label']),
        amount: String(r['amount'] ?? '0'),
        percentage: num(r['percentage']),
        valueUsd: num(r['value']),
      };
    }).filter((h) => h.address !== '');
  }

  async trendingPools(): Promise<Pool[]> {
    return this.pools(await this.get('/onchain/networks/solana/trending_pools?include=base_token,dex', POOL_TTL));
  }

  async newPools(): Promise<Pool[]> {
    return this.pools(await this.get('/onchain/networks/solana/new_pools?include=base_token,dex', POOL_TTL));
  }

  async poolPrices7d(poolAddress: string): Promise<number[]> {
    const json = await this.maybe(`/onchain/networks/solana/pools/${poolAddress}/ohlcv/hour?aggregate=4&limit=42&currency=usd`, POOL_TTL * 5, (j) => j);
    // newest first: [time, open, high, low, close, volume]
    return arr(obj(obj(obj(json)['data'])['attributes'])['ohlcv_list'])
      .map((row) => arr(row))
      .sort((a, b) => (num(a[0]) ?? 0) - (num(b[0]) ?? 0))
      .map((row) => num(row[4]))
      .filter((n): n is number => n !== null);
  }

  async poolTrades(poolAddress: string): Promise<Trade[]> {
    const json = await this.maybe(`/onchain/networks/solana/pools/${poolAddress}/trades`, PRICE_TTL, (j) => j);
    return tradeList(json, poolAddress);
  }

  walletBalances(address: string): Promise<WalletBalances | null> {
    return this.maybe(`/onchain/wallets/${address}/balances?networks=solana&sort=value_usd_desc&per_page=50`, PRICE_TTL, (json) => {
      const a = obj(obj(obj(json)['data'])['attributes']);
      return {
        totalValueUsd: num(a['total_value_usd']) ?? 0,
        holdingsCount: num(a['total_holdings']) ?? 0,
        holdings: arr(a['balances']).map((b) => {
          const h = obj(b);
          return {
            mint: String(h['address'] ?? ''),
            native: h['token_type'] === 'native',
            name: String(h['name'] ?? ''),
            symbol: String(h['symbol'] ?? ''),
            coinId: str(h['coingecko_coin_id']),
            balance: String(h['balance'] ?? '0'),
            priceUsd: num(h['price_usd']),
            valueUsd: num(h['value_usd']),
            change24hPct: num(h['h24_price_change_percentage']),
            liquidityUsd: num(h['total_reserve_in_usd']),
          };
        }).filter((h) => h.mint !== ''),
      };
    });
  }

  walletPnl(address: string): Promise<WalletPnl | null> {
    return this.maybe(`/onchain/wallets/${address}/pnl?networks=solana&per_page=100`, INFO_TTL, (json) => {
      const a = obj(obj(obj(json)['data'])['attributes']);
      return {
        realizedUsd: num(a['total_realized_pnl_usd']),
        unrealizedUsd: num(a['total_unrealized_pnl_usd']),
        tokensTraded: num(a['total_tokens']),
        tokens: arr(a['token_stats']).map((t) => {
          const s = obj(t);
          return {
            mint: String(s['address'] ?? ''), name: String(s['name'] ?? ''), symbol: String(s['symbol'] ?? ''),
            realizedUsd: num(s['realized_pnl_usd']), unrealizedUsd: num(s['unrealized_pnl_usd']),
            buys: num(s['total_buy_count']) ?? 0, sells: num(s['total_sell_count']) ?? 0,
            boughtUsd: num(s['total_buy_usd']), soldUsd: num(s['total_sell_usd']),
          };
        }).filter((t) => t.mint !== ''),
      };
    });
  }

  async walletTrades(address: string): Promise<Trade[]> {
    return tradeList(await this.maybe(`/onchain/networks/solana/wallets/${address}/trades?per_page=100`, PRICE_TTL, (j) => j), null);
  }

  /** A JSON:API pool list with its `included` tokens and DEXes. */
  private pools(json: unknown): Pool[] {
    const root = obj(json);
    const tokens = new Map<string, PoolToken>();
    const dexes = new Map<string, string>();
    for (const item of arr(root['included'])) {
      const i = obj(item);
      const a = obj(i['attributes']);
      if (i['type'] === 'token') {
        const mint = String(a['address'] ?? stripNetwork(i['id']));
        const image = str(a['image_url']);
        tokens.set(String(i['id']), {
          mint, name: String(a['name'] ?? ''), symbol: String(a['symbol'] ?? ''),
          imageUrl: image && !image.includes('missing') ? image : null, coinId: str(a['coingecko_coin_id']),
        });
      } else if (i['type'] === 'dex') dexes.set(String(i['id']), String(a['name'] ?? i['id']));
    }
    return arr(root['data']).map((item) => {
      const p = obj(item);
      const a = obj(p['attributes']);
      const rel = obj(p['relationships']);
      const baseId = String(obj(obj(rel['base_token'])['data'])['id'] ?? '');
      const dexId = String(obj(obj(rel['dex'])['data'])['id'] ?? '');
      return {
        address: String(a['address'] ?? stripNetwork(p['id'])),
        name: String(a['name'] ?? ''),
        dex: dexes.get(dexId) ?? dexId,
        liquidityUsd: num(a['reserve_in_usd']),
        volume24hUsd: num(obj(a['volume_usd'])['h24']),
        change24hPct: num(obj(a['price_change_percentage'])['h24']),
        priceUsd: num(a['base_token_price_usd']),
        createdAt: str(a['pool_created_at']),
        trades24h: trades(obj(a['transactions'])['h24']),
        baseMint: stripNetwork(baseId),
        baseToken: tokens.get(baseId) ?? null,
      };
    });
  }
}
