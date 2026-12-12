/** What the market module knows about tokens, shaped from CoinGecko's answers (no HTTP shapes past the adapter). */

/** A listed coin (`/coins/{id}`). */
export interface CoinInfo {
  id: string;
  symbol: string;
  name: string;
  description: { en: string; tr: string };
  categories: string[];
  imageUrl: string | null;
  homepage: string | null;
  twitter: string | null;
  /** YYYY-MM-DD, when CoinGecko knows it. */
  genesisDate: string | null;
  marketCapRank: number | null;
  priceUsd: number | null;
  change24hPct: number | null;
  marketCapUsd: number | null;
  fdvUsd: number | null;
  volume24hUsd: number | null;
  athUsd: number | null;
  athDate: string | null;
  /** How far below its all-time high, in percent (negative). */
  athChangePct: number | null;
  change7dPct: number | null;
  change30dPct: number | null;
  circulatingSupply: number | null;
  maxSupply: number | null;
  totalSupply: number | null;
  /** The chain CoinGecko lists as the coin's home; null for a layer 1's own coin. */
  assetPlatformId: string | null;
  solanaMint: string | null;
  sparkline7d: number[];
}

/** A token on Solana (`/onchain/networks/solana/tokens/{mint}`): exists for long-tail tokens with no coin page too. */
export interface OnchainToken {
  mint: string;
  name: string;
  symbol: string;
  decimals: number;
  imageUrl: string | null;
  coinId: string | null;
  priceUsd: number | null;
  fdvUsd: number | null;
  marketCapUsd: number | null;
  volume24hUsd: number | null;
  liquidityUsd: number | null;
}

/** `/onchain/networks/solana/tokens/{mint}/info`. */
export interface OnchainTokenInfo {
  mint: string;
  description: string;
  categories: string[];
  websites: string[];
  twitter: string | null;
  imageUrl: string | null;
  holdersCount: number | null;
  /** Share of supply held by the 10 biggest holders, in percent. */
  top10Pct: number | null;
  /** GeckoTerminal's trust score (0–100) and its parts. */
  gtScore: number | null;
  gtScoreDetails: { pool: number; transaction: number; creation: number; info: number; holders: number } | null;
  gtVerified: boolean;
  /** Whether someone can still mint more tokens / freeze holders' accounts; null when CoinGecko does not say. */
  mintAuthority: boolean | null;
  freezeAuthority: boolean | null;
  /** GeckoTerminal's honeypot flag; null = unknown. */
  honeypot: boolean | null;
  /** Share of supply in the deployer's wallet, in percent. */
  developerHoldingPct: number | null;
}

/** Trades in a pool over the last 24 hours. */
export interface Trades {
  buys: number;
  sells: number;
  buyers: number;
  sellers: number;
}

export interface PoolToken {
  mint: string;
  name: string;
  symbol: string;
  imageUrl: string | null;
  coinId: string | null;
}

export interface Pool {
  address: string;
  name: string;
  dex: string;
  liquidityUsd: number | null;
  volume24hUsd: number | null;
  change24hPct: number | null;
  /** The base token's price. */
  priceUsd: number | null;
  createdAt: string | null;
  trades24h: Trades | null;
  baseMint: string;
  baseToken: PoolToken | null;
}

export interface Holder {
  rank: number;
  address: string;
  label: string | null;
  /** Whole tokens. */
  amount: string;
  percentage: number | null;
  valueUsd: number | null;
}

/** One holding of a wallet (`/onchain/wallets/{address}/balances`), valued by CoinGecko. */
export interface WalletHolding {
  mint: string;
  native: boolean;
  name: string;
  symbol: string;
  coinId: string | null;
  /** Whole tokens, as CoinGecko gives them. */
  balance: string;
  priceUsd: number | null;
  valueUsd: number | null;
  change24hPct: number | null;
  /** Total pool reserves of the token: how easily the holding could be sold. */
  liquidityUsd: number | null;
}

export interface WalletBalances {
  totalValueUsd: number;
  holdingsCount: number;
  /** Biggest first. */
  holdings: WalletHolding[];
}

/** Trading stats of a wallet in one token (`/onchain/wallets/{address}/pnl`). */
export interface TokenPnl {
  mint: string;
  name: string;
  symbol: string;
  realizedUsd: number | null;
  unrealizedUsd: number | null;
  buys: number;
  sells: number;
  boughtUsd: number | null;
  soldUsd: number | null;
}

export interface WalletPnl {
  realizedUsd: number | null;
  unrealizedUsd: number | null;
  tokensTraded: number | null;
  tokens: TokenPnl[];
}

/** A DEX trade (a pool's or a wallet's trades). */
export interface Trade {
  txHash: string;
  at: string;
  trader: string;
  kind: 'buy' | 'sell';
  fromMint: string;
  toMint: string;
  fromAmount: string;
  toAmount: string;
  volumeUsd: number | null;
  poolAddress: string | null;
  dex: string | null;
}

/** One of a wallet's DEX trades (`/onchain/networks/solana/wallets/{w}/trades`), with CoinGecko's own id. */
export interface WalletTrade extends Trade {
  id: string;
}

/** A token transfer in or out of a wallet (`…/wallets/{w}/transfers`); native SOL included, swap legs too. */
export interface WalletTransfer {
  id: string;
  txHash: string;
  at: string;
  direction: 'in' | 'out';
  mint: string;
  /** Whole tokens. */
  amount: string;
  /** The other side: the sender of an incoming transfer, the receiver of an outgoing one. */
  counterparty: string | null;
  name: string;
  symbol: string;
  decimals: number | null;
}

/** A page of a cursor-paged list; `nextCursor` null on the last page. */
export interface CursorPage<T> {
  items: T[];
  nextCursor: string | null;
}

/** Both ends included, at minute precision; at most 30 days apart and never in the future (CoinGecko refuses both). */
export interface TimeWindow {
  from: Date;
  to: Date;
}

/** A top trader of a token (`/onchain/networks/solana/tokens/{mint}/top_traders`). */
export interface TopTrader {
  address: string;
  /** CoinGecko's address label and type (exchange, bot, ...), when it knows one. */
  label: string | null;
  type: string | null;
  buys: number;
  sells: number;
  realizedUsd: number | null;
  boughtUsd: number | null;
  soldUsd: number | null;
}

/** Raw token balance of some wallets for one mint. */
export interface TokenBalance {
  units: bigint;
  decimals: number;
}

/** Wrapped SOL, USDC and USDT: the quote side of most pools, never "trending long-tail tokens". */
export const QUOTE_MINTS = new Set([
  'So11111111111111111111111111111111111111112',
  'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB',
]);

/** Pools by depth, deepest first; pools without a known depth last. */
export function byLiquidity(pools: Pool[]): Pool[] {
  return [...pools].sort((a, b) => (b.liquidityUsd ?? -1) - (a.liquidityUsd ?? -1));
}

/** One entry per base token, in order, skipping quote tokens. */
export function distinctBaseTokens(pools: Pool[]): Pool[] {
  const seen = new Set<string>();
  const out: Pool[] = [];
  for (const pool of pools) {
    if (QUOTE_MINTS.has(pool.baseMint) || seen.has(pool.baseMint)) continue;
    seen.add(pool.baseMint);
    out.push(pool);
  }
  return out;
}

/**
 * Exact USD value of `units` (with `decimals`) at `priceUsd` (CoinGecko's decimal string), to 6 decimals, rounded down.
 * No floating point: the value decides eligibility.
 */
export function valueUsd(balance: TokenBalance, priceUsd: string): string {
  const PRICE_DECIMALS = 18n;
  const [whole = '0', fraction = ''] = priceUsd.trim().split('.');
  if (!/^\d+$/.test(whole) || !/^\d*$/.test(fraction)) throw new Error(`not a price: ${priceUsd}`);
  const price = BigInt(whole) * 10n ** PRICE_DECIMALS + BigInt(fraction.padEnd(Number(PRICE_DECIMALS), '0').slice(0, Number(PRICE_DECIMALS)) || '0');
  // units * price / 10^decimals is in 10^-18 dollars; keep 6
  const micros = (balance.units * price) / 10n ** BigInt(balance.decimals) / 10n ** (PRICE_DECIMALS - 6n);
  return formatFixed(micros, 6);
}

/** Base units → whole tokens as a decimal string, trailing zeros trimmed. */
export function formatFixed(units: bigint, decimals: number): string {
  const base = 10n ** BigInt(decimals);
  const frac = (units % base).toString().padStart(decimals, '0').replace(/0+$/, '');
  return `${units / base}${frac ? `.${frac}` : ''}`;
}

/** A plain decimal string for a CoinGecko price, which may arrive as a number in exponent form. */
export function decimalString(value: string | number): string {
  const s = String(value).trim();
  if (/^\d+(\.\d+)?$/.test(s)) return s;
  const n = Number(s);
  if (!Number.isFinite(n) || n < 0) throw new Error(`not a price: ${s}`);
  return n.toFixed(20).replace(/0+$/, '').replace(/\.$/, '');
}
