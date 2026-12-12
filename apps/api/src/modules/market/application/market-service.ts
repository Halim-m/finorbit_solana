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
  type ActiveWallets,
  type WalletAnalysis,
} from '@finscope/contracts';
import { CLOCK, type Clock } from '../../../shared/kernel/clock.js';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import { buildCampaignDraft, type Draft } from '../domain/campaign-draft.js';
import { assessTokenHealth } from '../domain/token-health.js';
import { byLiquidity, distinctBaseTokens, formatFixed, valueUsd, type Pool, type Trade } from '../domain/market.js';
import { looksLikeBot, walletActivity, walletSegments } from '../domain/wallet-profile.js';
import { MARKET_DATA, TOKEN_BALANCES, type MarketData, type TokenBalances } from '../ports/market-ports.js';

const TRENDING_SIZE = 12;
const ACTIVE_WALLETS = 20;
// active wallets: a trade of at least this much, at most this many wallets checked for bot-like trading, so many at once
const MIN_TRADE_USD = 20;
const MAX_WALLET_CHECKS = 60;
const CHECK_BATCH = 10;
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

  /**
   * A Solana wallet through CoinGecko's wallet endpoints: biggest holdings with their liquidity, PnL, latest trades and
   * a rule-based profile. `valueOf` gives the USD value it holds of any mint (for campaign tiers), "0" when none.
   */
  async walletAnalysis(address: string): Promise<{ view: Omit<WalletAnalysis, 'campaigns'>; valueOf: (mint: string) => string }> {
    const [balances, pnl, trades] = await Promise.all([
      this.market.walletBalances(address),
      this.market.walletPnl(address).catch(() => null),
      this.market.walletTrades(address).catch(() => [] as Trade[]),
    ]);
    const now = this.clock.now();
    const activity = walletActivity(trades, now);
    const symbols = new Map<string, string>([
      ['So11111111111111111111111111111111111111112', 'SOL'],
      ...(balances?.holdings ?? []).map((h) => [h.mint, h.symbol] as [string, string]),
      ...(pnl?.tokens ?? []).map((t) => [t.mint, t.symbol] as [string, string]),
    ]);
    const label = (mint: string) => symbols.get(mint) || `${mint.slice(0, 4)}…`;
    const magnitude = (t: { realizedUsd: number | null; unrealizedUsd: number | null }) => Math.abs(t.realizedUsd ?? 0) + Math.abs(t.unrealizedUsd ?? 0);
    const view: Omit<WalletAnalysis, 'campaigns'> = {
      address,
      totalValueUsd: balances?.totalValueUsd ?? 0,
      holdingsCount: balances?.holdingsCount ?? 0,
      holdings: (balances?.holdings ?? []).slice(0, 15),
      pnl: pnl && { ...pnl, tokens: [...pnl.tokens].sort((a, b) => magnitude(b) - magnitude(a)).slice(0, 10) },
      activity: {
        ...activity,
        recent: trades.slice(0, 10).map((t) => ({
          txHash: t.txHash, at: t.at, kind: t.kind, from: label(t.fromMint), to: label(t.toMint),
          fromAmount: t.fromAmount, toAmount: t.toAmount, volumeUsd: t.volumeUsd, dex: t.dex,
        })),
      },
      segments: walletSegments({ balances, pnl, activity, now }),
      ...this.attribution(),
    };
    const values = new Map((balances?.holdings ?? []).map((h) => [h.mint, h.valueUsd ?? 0]));
    return { view, valueOf: (mint) => (values.get(mint) ?? 0).toFixed(6) };
  }

  /**
   * Twenty people trading Solana's trending pools right now. Most of a hot pool's trades come from bots, so: wallets
   * seen once in the pools' latest trades, with a real amount, come first (taken in turn from each pool); each one's
   * own latest trades are then read and wallets trading a hundred times a day are left out. Only if too few remain are
   * the others added.
   */
  async activeWallets(): Promise<ActiveWallets> {
    return { wallets: await this.activeTraders(ACTIVE_WALLETS, { maxChecks: MAX_WALLET_CHECKS, fill: true }), ...this.attribution() };
  }

  /**
   * Up to `limit` wallets trading Solana's trending pools now, chosen as for `activeWallets`. `fill` tops a short list
   * up with wallets that were not checked; without it only checked, bot-free wallets come back (the analytics
   * population wants people, not a full list).
   */
  async activeTraders(limit: number, options: { maxChecks?: number; fill?: boolean; pools?: number } = {}): Promise<ActiveWallets['wallets']> {
    const maxChecks = options.maxChecks ?? limit * 3;
    const pools = distinctBaseTokens(await this.market.trendingPools()).slice(0, options.pools ?? 8);
    const lists = await Promise.all(pools.map((p) => this.market.poolTrades(p.address).catch(() => [] as Trade[])));
    const seen = new Map<string, number>();
    for (const t of lists.flat()) seen.set(t.trader, (seen.get(t.trader) ?? 0) + 1);
    const ordered = new Map<string, ActiveWallets['wallets'][number]>();
    for (let round = 0; lists.some((l) => l.length > round); round++) {
      lists.forEach((trades, i) => {
        const t = trades[round];
        if (!t || ordered.has(t.trader)) return;
        const pool = pools[i]!;
        ordered.set(t.trader, {
          address: t.trader, lastTradeAt: t.at, kind: t.kind, symbol: pool.baseToken?.symbol ?? pool.name.split(' / ')[0] ?? '',
          pool: pool.name, dex: pool.dex || null, volumeUsd: t.volumeUsd,
        });
      });
    }
    const likelyPeople = (w: ActiveWallets['wallets'][number]) => seen.get(w.address) === 1 && (w.volumeUsd ?? 0) >= MIN_TRADE_USD;
    const candidates = [...ordered.values()].sort((a, b) => Number(likelyPeople(b)) - Number(likelyPeople(a)));
    const now = this.clock.now();
    const people: ActiveWallets['wallets'] = [];
    const checked = new Set<string>();
    for (let i = 0; i < Math.min(candidates.length, maxChecks) && people.length < limit; i += CHECK_BATCH) {
      const batch = candidates.slice(i, Math.min(i + CHECK_BATCH, maxChecks));
      const bots = await Promise.all(batch.map(async (w) => {
        const trades = await this.market.walletTrades(w.address).catch(() => null);
        return trades !== null && looksLikeBot(walletActivity(trades, now));
      }));
      batch.forEach((w, j) => {
        checked.add(w.address);
        if (!bots[j] && people.length < limit) people.push(w);
      });
    }
    // too few people found: fill with the rest rather than show a short list
    if (options.fill) {
      for (const w of candidates) {
        if (people.length >= limit) break;
        if (!checked.has(w.address)) people.push(w);
      }
    }
    return people;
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
