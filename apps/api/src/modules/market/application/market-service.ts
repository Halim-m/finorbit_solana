import { Inject, Injectable } from '@nestjs/common';
import {
  COINGECKO_ATTRIBUTION_URL,
  type CampaignInput,
  type FromCoinGeckoBody,
  type HolderList,
  type TokenAnalysis,
  type TokenHealth,
  type TokenMarket,
  type TrendingResponse,
  type TrendingToken,
} from '@finscope/contracts';
import { CLOCK, type Clock } from '../../../shared/kernel/clock.js';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import { buildCampaignDraft, type Draft } from '../domain/campaign-draft.js';
import { assessTokenHealth } from '../domain/token-health.js';
import { byLiquidity, distinctBaseTokens, formatFixed, valueUsd, type Pool } from '../domain/market.js';
import { MARKET_DATA, TOKEN_BALANCES, type MarketData, type TokenBalances } from '../ports/market-ports.js';

const TRENDING_SIZE = 12;
// brand-new pools are mostly noise; only those with some depth make the strip
const NEW_POOL_MIN_LIQUIDITY = 10_000;

export interface HoldingValuation {
  wallets: string[];
  amount: string;
  priceUsd: string;
  valueUsd: string;
  at: string;
}

/** What other modules may ask the market module: CoinGecko data and Solana balances, shaped for the app. */
@Injectable()
export class MarketService {
  constructor(
    @Inject(MARKET_DATA) private readonly market: MarketData,
    @Inject(TOKEN_BALANCES) private readonly balances: TokenBalances,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  private attribution() {
    return { source: 'coingecko' as const, attributionUrl: COINGECKO_ATTRIBUTION_URL, updatedAt: this.clock.now().toISOString() };
  }

  /** The market card of a Solana token. */
  async tokenMarket(mint: string): Promise<TokenMarket> {
    const [token, pools] = await Promise.all([this.market.token(mint), this.market.tokenPools(mint)]);
    if (!token) throw new DomainError('not_found', 'token_not_found');
    const top = byLiquidity(pools)[0] ?? null;
    // a listed coin has the richer numbers; a long-tail token falls back to its deepest pool
    const coin = token.coinId ? await this.market.coin(token.coinId).catch(() => null) : null;
    const sparkline = coin?.sparkline7d.length ? coin.sparkline7d : top ? await this.market.poolPrices7d(top.address).catch(() => []) : [];
    return {
      mint,
      coinId: token.coinId,
      name: coin?.name ?? token.name,
      symbol: (coin?.symbol ?? token.symbol).toUpperCase(),
      imageUrl: coin?.imageUrl ?? token.imageUrl,
      priceUsd: coin?.priceUsd ?? token.priceUsd ?? top?.priceUsd ?? null,
      change24hPct: coin?.change24hPct ?? top?.change24hPct ?? null,
      marketCapUsd: coin?.marketCapUsd ?? token.marketCapUsd,
      fdvUsd: coin?.fdvUsd ?? token.fdvUsd,
      volume24hUsd: coin?.volume24hUsd ?? token.volume24hUsd,
      topPool: top ? { address: top.address, name: top.name, dex: top.dex, liquidityUsd: top.liquidityUsd } : null,
      sparkline7d: downsample(sparkline, 56),
      links: {
        homepage: coin?.homepage ?? null,
        twitter: coin?.twitter ? `https://x.com/${coin.twitter}` : null,
        coingecko: token.coinId ? `https://www.coingecko.com/en/coins/${token.coinId}` : `https://www.geckoterminal.com/solana/tokens/${mint}`,
        explorer: `https://solscan.io/token/${mint}`,
      },
      ...this.attribution(),
    };
  }

  /** The health card of a Solana token: rule-based checks over CoinGecko onchain data. */
  async tokenHealth(mint: string): Promise<TokenHealth> {
    const [token, info, pools] = await Promise.all([
      this.market.token(mint),
      this.market.tokenInfo(mint).catch(() => null),
      this.market.tokenPools(mint).catch(() => [] as Pool[]),
    ]);
    if (!token) throw new DomainError('not_found', 'token_not_found');
    const coin = token.coinId ? await this.market.coin(token.coinId).catch(() => null) : null;
    return { ...assessTokenHealth({ mint, coin, token, info, pools, now: this.clock.now() }), ...this.attribution() };
  }

  /** Everything the console shows about a token, found by CoinGecko coin id or Solana mint. */
  async analysis(query: string): Promise<TokenAnalysis> {
    const mint = await this.resolveMint(query);
    const [market, health, holders] = await Promise.all([
      this.tokenMarket(mint),
      this.tokenHealth(mint),
      this.market.topHolders(mint).catch(() => []),
    ]);
    return { market, health, holders };
  }

  /** A Solana mint as given, or the Solana mint of a CoinGecko coin id. */
  private async resolveMint(query: string): Promise<string> {
    const q = query.trim();
    if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(q)) return q;
    if (!/^[a-z0-9][a-z0-9-]{0,99}$/.test(q.toLowerCase())) throw new DomainError('invalid', 'invalid_query');
    const coin = await this.market.coin(q.toLowerCase());
    if (!coin) throw new DomainError('not_found', 'coin_not_found');
    if (!coin.solanaMint) throw new DomainError('invalid', 'no_solana_mint');
    return coin.solanaMint;
  }

  /** Long-tail Solana tokens trading now: trending pools first, then deep enough new pools, one row per token. */
  async trending(): Promise<TrendingResponse> {
    const [trending, fresh] = await Promise.all([
      this.market.trendingPools(),
      this.market.newPools().catch(() => [] as Pool[]),
    ]);
    const pools = distinctBaseTokens([...trending, ...fresh.filter((p) => (p.liquidityUsd ?? 0) >= NEW_POOL_MIN_LIQUIDITY)]);
    const tokens: TrendingToken[] = pools.slice(0, TRENDING_SIZE).map((p) => ({
      mint: p.baseMint,
      coinId: p.baseToken?.coinId ?? null,
      name: p.baseToken?.name ?? p.name.split(' / ')[0] ?? p.name,
      symbol: p.baseToken?.symbol ?? p.name.split(' / ')[0] ?? '',
      imageUrl: p.baseToken?.imageUrl ?? null,
      priceUsd: p.priceUsd,
      change24hPct: p.change24hPct,
      volume24hUsd: p.volume24hUsd,
      liquidityUsd: p.liquidityUsd,
      dex: p.dex || null,
      poolAddress: p.address,
    }));
    return { tokens, ...this.attribution() };
  }

  async holders(mint: string): Promise<HolderList> {
    return { mint, holders: await this.market.topHolders(mint), ...this.attribution() };
  }

  /** A draft campaign about a coin (by CoinGecko id, which must have a Solana mint) or a Solana token (by mint). */
  async draft(body: FromCoinGeckoBody): Promise<Draft> {
    let mint = body.mint ?? null;
    let coin = null;
    if (body.coinId) {
      coin = await this.market.coin(body.coinId);
      if (!coin) throw new DomainError('not_found', 'coin_not_found');
      if (!coin.solanaMint) throw new DomainError('invalid', 'no_solana_mint');
      mint = coin.solanaMint;
    }
    const [token, info, pools, holders] = await Promise.all([
      this.market.token(mint!),
      this.market.tokenInfo(mint!).catch(() => null),
      this.market.tokenPools(mint!).catch(() => [] as Pool[]),
      this.market.topHolders(mint!).catch(() => []),
    ]);
    if (!token) throw new DomainError('not_found', 'token_not_found');
    if (!coin && token.coinId) coin = await this.market.coin(token.coinId).catch(() => null);
    return buildCampaignDraft({ mint: mint!, coin, token, info, pools, holders, now: this.clock.now() });
  }

  async draftInput(body: FromCoinGeckoBody): Promise<CampaignInput> {
    return (await this.draft(body)).input;
  }

  /** Raw balance of `mint` across these owners on Solana mainnet. */
  balanceOf(owners: string[], mint: string) {
    return this.balances.balanceOf(owners, mint);
  }

  /**
   * What these wallets hold of `mint` on Solana mainnet, valued at CoinGecko's current onchain price. Never a guess:
   * an RPC or price failure is an `unavailable` error.
   */
  async valueHolding(wallets: string[], mint: string): Promise<HoldingValuation> {
    const [balance, prices] = await Promise.all([this.balances.balanceOf(wallets, mint), this.market.tokenPrices([mint])]);
    const price = prices.get(mint);
    if (!price) throw new DomainError('unavailable', 'price_unavailable');
    return {
      wallets,
      amount: formatFixed(balance.units, balance.decimals),
      priceUsd: price,
      valueUsd: valueUsd(balance, price),
      at: this.clock.now().toISOString(),
    };
  }
}

/** At most `size` points, evenly spaced, keeping the last (the current price). */
function downsample(points: number[], size: number): number[] {
  if (points.length <= size) return points;
  const step = (points.length - 1) / (size - 1);
  return Array.from({ length: size }, (_, i) => points[Math.round(i * step)]!);
}
