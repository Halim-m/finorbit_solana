import type { Randomness } from '../domain/participation.js';

export const RANDOMNESS = Symbol('Randomness');

/** Whether someone can be handed a winner's place: an active account with a wallet to be paid to. */
export interface WinnerChecks {
  canWin(userId: number): Promise<boolean>;
}
export const WINNER_CHECKS = Symbol('WinnerChecks');
export type { Randomness };
