import { describe, expect, it } from 'vitest';
import { isPayable, issuedClaimExpired, toTokens, toUnits } from './money.js';

describe('money', () => {
  it('converts rewards exactly, in both directions, in USDC units (6 decimals)', () => {
    expect(toUnits('25.500000')).toBe(25_500_000n);
    expect(toUnits('10')).toBe(10_000_000n);
    expect(toUnits('0.000001')).toBe(1n);
    expect(toUnits('1.5000000000')).toBe(1_500_000n); // trailing zeros past 6 are harmless
    expect(toTokens(25_500_000n)).toBe('25.5');
    expect(toTokens(toUnits('123456789.123456'))).toBe('123456789.123456');
    expect(toTokens('0')).toBe('0');
  });

  it('refuses a reward finer than USDC can pay instead of rounding it away', () => {
    expect(() => toUnits('0.0000001')).toThrow('decimals');
  });

  it('pays only winners whose social check passed or was never required', () => {
    expect(isPayable({ status: 'won', socialStatus: 'not_required' })).toBe(true);
    expect(isPayable({ status: 'won', socialStatus: 'verified' })).toBe(true);
    for (const socialStatus of ['pending', 'failed', 'unavailable'] as const) {
      expect(isPayable({ status: 'won', socialStatus })).toBe(false);
    }
    expect(isPayable({ status: 'void', socialStatus: 'verified' })).toBe(false);
  });

  it('replaces an issued claim only once it can never land', () => {
    expect(issuedClaimExpired({ validHeight: 100 }, 99)).toBe(false);
    expect(issuedClaimExpired({ validHeight: 100 }, 100)).toBe(false);
    expect(issuedClaimExpired({ validHeight: 100 }, 101)).toBe(true);
  });
});
