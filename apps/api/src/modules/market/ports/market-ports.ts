import type {
  CoinInfo, CursorPage, Holder, OnchainToken, OnchainTokenInfo, Pool, TimeWindow, TokenBalance, TopTrader, Trade, WalletBalances, WalletPnl,
  WalletTrade, WalletTransfer,
} from '../domain/market.js';

/**
 * CoinGecko, as this app needs it. Every method throws DomainError('unavailable', 'market_unavailable') when there is
 * no key or CoinGecko cannot answer; "does not exist" is null (or an empty list), never an error.
 */
export interface MarketData {
  coin(id: string): Promise<CoinInfo | null>;
  token(mint: string): Promise<OnchainToken | null>;
  tokenInfo(mint: string): Promise<OnchainTokenInfo | null>;
  tokenPools(mint: string): Promise<Pool[]>;
  /** Current USD prices by mint, as decimal strings; mints CoinGecko cannot price are absent. */
  tokenPrices(mints: string[]): Promise<Map<string, string>>;
  /** The biggest holders, 10 unless `count` says more (CoinGecko gives at most 40 on Solana). */
  topHolders(mint: string, count?: number): Promise<Holder[]>;
  trendingPools(): Promise<Pool[]>;
  newPools(): Promise<Pool[]>;
  /** About a week of closing prices for a pool's base token, oldest first. */
  poolPrices7d(poolAddress: string): Promise<number[]>;
  /** The latest trades in a pool, newest first. */
  poolTrades(poolAddress: string): Promise<Trade[]>;
  /** A Solana wallet's holdings with USD values; null when CoinGecko does not know the wallet. */
  walletBalances(address: string): Promise<WalletBalances | null>;
  /** A Solana wallet's realized and unrealized PnL, per token; null when it never traded. */
  walletPnl(address: string): Promise<WalletPnl | null>;
  /** A Solana wallet's latest DEX trades, newest first. */
  walletTrades(address: string): Promise<Trade[]>;
}

/** Token balances on Solana mainnet (where the real tokens live, whatever cluster rewards run on). */
export interface TokenBalances {
  /** The total held by these owners for this mint (SPL Token and Token-2022). Throws DomainError unavailable on RPC failure. */
  balanceOf(owners: string[], mint: string): Promise<TokenBalance>;
}

/**
 * CoinGecko's onchain data for background work (the analytics jobs): whole wallet histories page by page, tokens in
 * batches, top traders. Paced under the plan's rate limit and retried on 429/5xx; nothing is cached but token info
 * and coins. Errors as in MarketData; a wallet CoinGecko does not know gives an empty page or null.
 */
export interface OnchainData {
  /** One page of a wallet's DEX trades inside the window, newest first; pass `nextCursor` back for the next page. */
  walletTradesPage(address: string, window: TimeWindow, cursor: string | null): Promise<CursorPage<WalletTrade>>;
  /** One page of a wallet's token transfers (native SOL included) inside the window, newest first. */
  walletTransfersPage(address: string, window: TimeWindow, cursor: string | null): Promise<CursorPage<WalletTransfer>>;
  /** One page (1-based, 300 tokens a page, biggest realized PnL first) of a wallet's PnL; null when it never traded. */
  walletPnlPage(address: string, page: number): Promise<WalletPnl | null>;
  /** One page (1-based, 100 a page, biggest value first) of a wallet's Solana holdings; null when CoinGecko does not know it. */
  walletHoldingsPage(address: string, page: number): Promise<WalletBalances | null>;
  /** Onchain data of many tokens (asked 30 at a time); mints GeckoTerminal does not know are left out. */
  tokensMulti(mints: string[]): Promise<OnchainToken[]>;
  tokenInfo(mint: string): Promise<OnchainTokenInfo | null>;
  coin(id: string): Promise<CoinInfo | null>;
  topHolders(mint: string, count?: number): Promise<Holder[]>;
  /** Up to `count` (≤ 50) top traders of a token. CoinGecko only covers tokens created after Sept 2023: older ones give []. */
  topTraders(mint: string, count: number): Promise<TopTrader[]>;
}

export const MARKET_DATA = Symbol('MarketData');
export const ONCHAIN_DATA = Symbol('OnchainData');
export const TOKEN_BALANCES = Symbol('TokenBalances');
