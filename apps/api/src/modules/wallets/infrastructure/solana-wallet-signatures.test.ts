import { ed25519 } from '@noble/curves/ed25519';
import bs58 from 'bs58';
import { describe, expect, it } from 'vitest';
import type { Env } from '../../../shared/config/env.js';
import { SolanaWalletSignatures } from './solana-wallet-signatures.js';

const env = { SIWE_DOMAIN: 'finorbit.app', SOLANA_CLUSTER: 'devnet' } as Env;

function keypair() {
  const secret = ed25519.utils.randomPrivateKey();
  return { secret, address: bs58.encode(ed25519.getPublicKey(secret)) };
}

const sign = (secret: Uint8Array, message: string) => ed25519.sign(new TextEncoder().encode(message), secret);

describe('Solana wallet signatures', () => {
  const sigs = new SolanaWalletSignatures(env);
  const issuedAt = new Date('2026-12-12T10:00:00Z');
  const expiresAt = new Date('2026-12-12T10:10:00Z');

  it('writes a Sign In With Solana message for the configured domain and cluster, keeping the address as is', () => {
    const { address } = keypair();
    const message = sigs.challenge({ address, nonce: 'abc123def456', issuedAt, expiresAt });
    expect(message.split('\n').slice(0, 2)).toEqual(['finorbit.app wants you to sign in with your Solana account:', address]);
    expect(message).toContain('Solana cüzdanını bağlıyorum');
    expect(message).toContain('URI: https://finorbit.app');
    expect(message).toContain('Chain ID: devnet');
    expect(message).toContain('Nonce: abc123def456');
    expect(message).toContain('Expiration Time: 2026-12-12T10:10:00.000Z');
  });

  it('accepts the wallet key signature in base58 or base64, and nothing else', async () => {
    const { secret, address } = keypair();
    const message = sigs.challenge({ address, nonce: 'n0nce-0001', issuedAt, expiresAt });
    const signature = sign(secret, message);
    expect(await sigs.verify({ address, message, signature: bs58.encode(signature) })).toBe(true);
    expect(await sigs.verify({ address, message, signature: Buffer.from(signature).toString('base64') })).toBe(true);

    const other = keypair();
    expect(await sigs.verify({ address: other.address, message, signature: bs58.encode(signature) })).toBe(false);
    expect(await sigs.verify({ address, message: message + ' ', signature: bs58.encode(signature) })).toBe(false);
    expect(await sigs.verify({ address, message, signature: bs58.encode(sign(other.secret, message)) })).toBe(false);
    expect(await sigs.verify({ address, message, signature: 'not-a-signature' })).toBe(false);
  });

  it('does not accept the address in another letter case', async () => {
    const { secret, address } = keypair();
    const message = sigs.challenge({ address, nonce: 'n0nce-0002', issuedAt, expiresAt });
    const signature = bs58.encode(sign(secret, message));
    expect(await sigs.verify({ address: address.toLowerCase(), message, signature })).toBe(false);
  });
});
