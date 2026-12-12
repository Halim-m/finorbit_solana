import type { HoldingSnapshot, Randomness } from '../domain/participation.js';

export const RANDOMNESS = Symbol('Randomness');

/** Whether someone can be handed a winner's place: an active account with a wallet to be paid to. */
export interface WinnerChecks {
  canWin(userId: number): Promise<boolean>;
}
export const WINNER_CHECKS = Symbol('WinnerChecks');
export type { Randomness };

/** Holding campaigns: a person's proven Solana wallets and what they hold of a token, valued by CoinGecko. */
export interface Holdings {
  /** Proven wallets that are Solana addresses, exactly as proven (base58 is case-sensitive). */
  solanaWallets(userId: number): Promise<string[]>;
  /** Throws DomainError('unavailable', …) when the chain or the price cannot be read: never a guess. */
  value(wallets: string[], mint: string): Promise<HoldingSnapshot>;
}
export const HOLDINGS = Symbol('Holdings');
