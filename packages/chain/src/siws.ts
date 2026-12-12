import { ed25519 } from '@noble/curves/ed25519';
import bs58 from 'bs58';
import { decodeAddress } from './address.js';

export type SolanaCluster = 'mainnet-beta' | 'devnet' | 'testnet';

export interface SignInInput {
  domain: string;
  address: string;
  statement: string;
  uri: string;
  nonce: string;
  cluster: SolanaCluster;
  issuedAt: Date;
  expirationTime: Date;
}

const CHAIN_ID: Record<SolanaCluster, string> = { 'mainnet-beta': 'mainnet', devnet: 'devnet', testnet: 'testnet' };

/**
 * The Sign In With Solana text (the CAIP-122 / EIP-4361 layout Phantom and Solflare render as a sign-in request).
 * The server writes it; the client signs it byte for byte.
 */
export function signInMessage(i: SignInInput): string {
  return [
    `${i.domain} wants you to sign in with your Solana account:`,
    i.address,
    '',
    i.statement,
    '',
    `URI: ${i.uri}`,
    'Version: 1',
    `Chain ID: ${CHAIN_ID[i.cluster]}`,
    `Nonce: ${i.nonce}`,
    `Issued At: ${i.issuedAt.toISOString()}`,
    `Expiration Time: ${i.expirationTime.toISOString()}`,
  ].join('\n');
}

/** Wallets return the 64-byte signature as bytes; clients send it base58 (or base64) encoded. */
export function decodeSignature(signature: string): Uint8Array | null {
  const s = signature.trim();
  try {
    const b58 = /^[1-9A-HJ-NP-Za-km-z]+$/.test(s) ? bs58.decode(s) : null;
    if (b58?.length === 64) return b58;
  } catch {
    // fall through to base64
  }
  if (/^[A-Za-z0-9+/]+={0,2}$/.test(s)) {
    const b64 = Uint8Array.from(Buffer.from(s, 'base64'));
    if (b64.length === 64) return b64;
  }
  return null;
}

/** True when `signature` is the ed25519 signature of `message` (UTF-8) by `address`. */
export function verifySignedMessage(input: { address: string; message: string; signature: string }): boolean {
  const key = decodeAddress(input.address);
  const sig = decodeSignature(input.signature);
  if (!key || !sig) return false;
  try {
    return ed25519.verify(sig, new TextEncoder().encode(input.message), key);
  } catch {
    return false;
  }
}
