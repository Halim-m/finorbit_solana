import { z } from 'zod';
import { SolanaAddress } from './wallets.js';

/** CoinGecko's attribution: every view built from its data names it and links to it. */
export const COINGECKO_ATTRIBUTION_URL = 'https://www.coingecko.com/?utm_source=finorbit&utm_medium=referral';

const Attribution = {
  source: z.literal('coingecko'),
  attributionUrl: z.string(),
  updatedAt: z.string(),
};

export const MarketPool = z.object({
  address: z.string(),
  name: z.string(),
  dex: z.string(),
  liquidityUsd: z.number().nullable(),
});

/** GET /campaigns/:id/market: the campaign token's market, from CoinGecko. Numbers are for display only. */
export const TokenMarket = z.object({
  mint: z.string(),
  coinId: z.string().nullable(),
  name: z.string(),
  symbol: z.string(),
  imageUrl: z.string().nullable(),
  priceUsd: z.number().nullable(),
  change24hPct: z.number().nullable(),
  marketCapUsd: z.number().nullable(),
  fdvUsd: z.number().nullable(),
  volume24hUsd: z.number().nullable(),
  topPool: MarketPool.nullable(),
  /** About a week of prices, oldest first, for a sparkline. */
  sparkline7d: z.array(z.number()),
  links: z.object({
    homepage: z.string().nullable(),
    twitter: z.string().nullable(),
    coingecko: z.string().nullable(),
    explorer: z.string(),
  }),
  ...Attribution,
});
export type TokenMarket = z.infer<typeof TokenMarket>;

export const TrendingToken = z.object({
  mint: z.string(),
  coinId: z.string().nullable(),
  name: z.string(),
  symbol: z.string(),
  imageUrl: z.string().nullable(),
  priceUsd: z.number().nullable(),
  change24hPct: z.number().nullable(),
  volume24hUsd: z.number().nullable(),
  liquidityUsd: z.number().nullable(),
  dex: z.string().nullable(),
  poolAddress: z.string(),
});
export type TrendingToken = z.infer<typeof TrendingToken>;

/** GET /market/trending: long-tail Solana tokens trading now (trending and new pools, one row per token). */
export const TrendingResponse = z.object({ tokens: z.array(TrendingToken), ...Attribution });
export type TrendingResponse = z.infer<typeof TrendingResponse>;

/** POST /admin/campaigns/from-coingecko: a CoinGecko coin id (must have a Solana mint) or a Solana mint. */
export const FromCoinGeckoBody = z
  .object({
    coinId: z.string().trim().regex(/^[a-z0-9][a-z0-9-]{0,99}$/).optional(),
    mint: SolanaAddress.optional(),
  })
  .refine((b) => Boolean(b.coinId) !== Boolean(b.mint), { message: 'exactly one of coinId or mint' });
export type FromCoinGeckoBody = z.infer<typeof FromCoinGeckoBody>;

/** GET /admin/market/holders/:mint: the biggest holders, valued by CoinGecko. */
export const HolderList = z.object({
  mint: z.string(),
  holders: z.array(z.object({
    rank: z.number().int(),
    address: z.string(),
    label: z.string().nullable(),
    amount: z.string(),
    percentage: z.number().nullable(),
    valueUsd: z.number().nullable(),
  })),
  ...Attribution,
});
export type HolderList = z.infer<typeof HolderList>;

/** One signal of a token's health, computed from CoinGecko onchain data. */
export const HealthCheck = z.object({
  id: z.enum(['authorities', 'honeypot', 'concentration', 'developer', 'liquidity', 'age', 'activity', 'turnover', 'volatility', 'drawdown', 'supply']),
  level: z.enum(['good', 'watch', 'risk']),
  title: z.object({ tr: z.string(), en: z.string() }),
  detail: z.object({ tr: z.string(), en: z.string() }),
});
export type HealthCheck = z.infer<typeof HealthCheck>;

/**
 * GET /campaigns/:id/health: the campaign token's health card. A rule-based reading of CoinGecko onchain data
 * (contract authorities, holder concentration, liquidity, pool age, trading, volatility), not financial advice.
 */
export const TokenHealth = z.object({
  mint: z.string(),
  name: z.string(),
  symbol: z.string(),
  /** Overall risk from the checks: high with two red flags (or one critical), medium with one or several cautions. */
  risk: z.enum(['low', 'medium', 'high']),
  gtScore: z.number().nullable(),
  gtScoreDetails: z.object({ pool: z.number(), transaction: z.number(), creation: z.number(), info: z.number(), holders: z.number() }).nullable(),
  gtVerified: z.boolean(),
  holdersCount: z.number().nullable(),
  top10Pct: z.number().nullable(),
  checks: z.array(HealthCheck),
  ...Attribution,
});
export type TokenHealth = z.infer<typeof TokenHealth>;

/** GET /admin/market/analysis/:query: everything the console shows about a token (CoinGecko coin id or Solana mint). */
export const TokenAnalysis = z.object({
  market: TokenMarket,
  health: TokenHealth,
  holders: HolderList.shape.holders,
});
export type TokenAnalysis = z.infer<typeof TokenAnalysis>;
