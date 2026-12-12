import { isWalletAddress } from '@finscope/chain';
import { DomainError } from '../../../shared/kernel/domain-error.js';

/** Solana addresses are shown as stored: base58 has no checksum casing. */
export function displayAddress(address: string): string {
  return address;
}

/** A Solana wallet (on-curve ed25519 key), trimmed. Base58 is case-sensitive: never lowercase it. */
export function normalizeAddress(address: string): string {
  const trimmed = address.trim();
  if (!isWalletAddress(trimmed)) throw new DomainError('invalid', 'invalid_address');
  return trimmed;
}

export interface WalletProofView {
  walletId: number;
  address: string;
  verifiedAt: Date;
  payout: boolean;
}

export const NONCE_TTL_MS = 10 * 60_000;
