import { describe, expect, it } from 'vitest';
import { telegramLabel } from './telegram.js';

describe('telegramLabel', () => {
  it('prefers the username, falls back to the name, and ignores junk', () => {
    expect(telegramLabel({ username: 'halim_m', first_name: 'Halim' })).toBe('@halim_m');
    expect(telegramLabel({ first_name: ' Halim ', last_name: 'M.' })).toBe('Halim M.');
    expect(telegramLabel({ first_name: 'A‮b\u0000' })).toBe('Ab');
    expect(telegramLabel({ username: { a: 1 }, first_name: 42 })).toBeNull();
    expect(telegramLabel(undefined)).toBeNull();
    expect(telegramLabel({ first_name: 'x'.repeat(100) })).toHaveLength(64);
  });
});
