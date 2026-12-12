import { ed25519 } from '@noble/curves/ed25519';
import bs58 from 'bs58';
import { describe, expect, it } from 'vitest';
import { fromBaseUnits, isSolanaAddress, isWalletAddress, signInMessage, toBaseUnits, verifySignedMessage, USDC_MINT } from './index.js';

describe('addresses', () => {
  it('accepts base58 keys and keeps their case meaningful', () => {
    expect(isSolanaAddress(USDC_MINT['mainnet-beta'])).toBe(true);
    expect(isSolanaAddress(USDC_MINT['mainnet-beta'].toLowerCase())).toBe(false);
    expect(isSolanaAddress('0x' + 'a'.repeat(40))).toBe(false);
  });
  it('tells wallets from program-derived addresses', () => {
    const key = bs58.encode(ed25519.getPublicKey(ed25519.utils.randomPrivateKey()));
    expect(isWalletAddress(key)).toBe(true);
  });
});

describe('sign in with Solana', () => {
  it('verifies the signer and rejects anyone else', () => {
    const secret = ed25519.utils.randomPrivateKey();
    const address = bs58.encode(ed25519.getPublicKey(secret));
    const message = signInMessage({
      domain: 'finorbit.app', address, statement: 'hi', uri: 'https://finorbit.app', nonce: 'abc', cluster: 'devnet',
      issuedAt: new Date('2026-12-12T00:00:00Z'), expirationTime: new Date('2026-12-12T00:10:00Z'),
    });
    expect(message.split('\n')[1]).toBe(address);
    const sig = ed25519.sign(new TextEncoder().encode(message), secret);
    expect(verifySignedMessage({ address, message, signature: bs58.encode(sig) })).toBe(true);
    expect(verifySignedMessage({ address, message, signature: Buffer.from(sig).toString('base64') })).toBe(true);
    const other = bs58.encode(ed25519.getPublicKey(ed25519.utils.randomPrivateKey()));
    expect(verifySignedMessage({ address: other, message, signature: bs58.encode(sig) })).toBe(false);
    expect(verifySignedMessage({ address, message: message + ' ', signature: bs58.encode(sig) })).toBe(false);
  });
});

describe('units', () => {
  it('round-trips USDC amounts exactly', () => {
    expect(toBaseUnits('25.5')).toBe(25_500_000n);
    expect(toBaseUnits('0.000001')).toBe(1n);
    expect(fromBaseUnits(25_500_000n)).toBe('25.5');
    expect(fromBaseUnits(3_000_000_000n)).toBe('3000');
  });
});
