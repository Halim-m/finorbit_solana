import type { CoinInfo, Holder, OnchainToken, OnchainTokenInfo, Pool, TokenBalance, Trade, WalletBalances, WalletPnl } from '../domain/market.js';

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
  topHolders(mint: string): Promise<Holder[]>;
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

export const MARKET_DATA = Symbol('MarketData');
export const TOKEN_BALANCES = Symbol('TokenBalances');
