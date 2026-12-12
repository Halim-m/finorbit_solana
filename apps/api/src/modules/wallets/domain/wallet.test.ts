import { ed25519 } from '@noble/curves/ed25519';
import bs58 from 'bs58';
import { describe, expect, it } from 'vitest';
import { displayAddress, normalizeAddress } from './wallet.js';

/** 32 bytes that are no ed25519 point, like a program-derived address: nobody holds a key for it. */
function offCurve(): string {
  for (let i = 0; ; i++) {
    const bytes = new Uint8Array(32).fill(i % 256);
    bytes[0] = i;
    try {
      ed25519.ExtendedPoint.fromHex(bytes);
    } catch {
      return bs58.encode(bytes);
    }
  }
}

describe('wallet addresses', () => {
  const address = bs58.encode(ed25519.getPublicKey(ed25519.utils.randomPrivateKey()));

  it('keep their base58 case, only trimmed', () => {
    expect(normalizeAddress(`  ${address} `)).toBe(address);
    expect(displayAddress(address)).toBe(address);
  });

  it('refuse EVM addresses, garbage and off-curve (program-derived) keys', () => {
    expect(() => normalizeAddress('0x' + 'ab'.repeat(20))).toThrow('invalid_address');
    expect(() => normalizeAddress('hello')).toThrow('invalid_address');
    expect(() => normalizeAddress(offCurve())).toThrow('invalid_address');
  });
});
