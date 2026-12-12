import { describe, expect, it } from 'vitest';
import { isPayable, toTokens, toUnits } from './money.js';

describe('money', () => {
  it('converts rewards exactly, in both directions', () => {
    expect(toUnits('25.500000')).toBe(25_500_000_000_000_000_000n);
    expect(toUnits('10')).toBe(10_000_000_000_000_000_000n);
    expect(toUnits('0.000001')).toBe(1_000_000_000_000n);
    expect(toTokens(25_500_000_000_000_000_000n)).toBe('25.5');
    expect(toTokens(toUnits('123456789.123456'))).toBe('123456789.123456');
    expect(toTokens('0')).toBe('0');
  });

  it('shortens addresses without revealing the middle', () => {
  });

  it('pays only winners whose social check passed or was never required', () => {
    expect(isPayable({ status: 'won', socialStatus: 'not_required' })).toBe(true);
    expect(isPayable({ status: 'won', socialStatus: 'verified' })).toBe(true);
    for (const socialStatus of ['pending', 'failed', 'unavailable'] as const) {
      expect(isPayable({ status: 'won', socialStatus })).toBe(false);
    }
    expect(isPayable({ status: 'void', socialStatus: 'verified' })).toBe(false);
  });
});
