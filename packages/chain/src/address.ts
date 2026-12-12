import { ed25519 } from '@noble/curves/ed25519';
import bs58 from 'bs58';

/** Raw 32 bytes of a base58 Solana public key, or null when it is not one. */
export function decodeAddress(value: string): Uint8Array | null {
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value)) return null;
  try {
    const bytes = bs58.decode(value);
    return bytes.length === 32 ? bytes : null;
  } catch {
    return null;
  }
}

/** Any Solana account address (wallets, mints, program-derived accounts). Base58 is case-sensitive: never lowercase it. */
export function isSolanaAddress(value: string): boolean {
  return decodeAddress(value.trim()) !== null;
}

/**
 * A wallet a person can sign with: a valid key that lies on the ed25519 curve. Program-derived addresses are off the
 * curve and have no private key, so they can never prove ownership.
 */
export function isWalletAddress(value: string): boolean {
  const bytes = decodeAddress(value.trim());
  if (!bytes) return false;
  try {
    ed25519.ExtendedPoint.fromHex(bytes);
    return true;
  } catch {
    return false;
  }
}

/** "7xKX…AsU" for display. */
export const shortAddress = (address: string): string =>
  address.length > 10 ? `${address.slice(0, 4)}…${address.slice(-4)}` : address;
