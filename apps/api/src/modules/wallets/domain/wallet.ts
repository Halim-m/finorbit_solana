import { getAddress, isAddress } from 'viem';
import { DomainError } from '../../../shared/kernel/domain-error.js';

/** Checksummed form for display; the database stores lowercase. */
export function displayAddress(address: string): string {
  return getAddress(address);
}

export function normalizeAddress(address: string): string {
  if (!isAddress(address, { strict: false })) throw new DomainError('invalid', 'invalid_address');
  return address.toLowerCase();
}

export interface WalletProofView {
  walletId: number;
  address: string;
  verifiedAt: Date;
  payout: boolean;
}

export const NONCE_TTL_MS = 10 * 60_000;
