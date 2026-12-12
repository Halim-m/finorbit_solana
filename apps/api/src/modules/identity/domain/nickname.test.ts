import { describe, expect, it } from 'vitest';
import { defaultNickname, nicknameFor } from './nickname.js';

describe('nicknames', () => {
  it('gives every id its own default, without counting accounts', () => {
    expect(defaultNickname(1)).toBe('Orbi-7919993');
    expect(defaultNickname(2)).toBe('Orbi-5839986');
    const names = new Set(Array.from({ length: 50_000 }, (_, i) => defaultNickname(i + 1)));
    expect(names.size).toBe(50_000);
  });

  it('keeps a valid name, falls back to the default when cleared, and refuses the rest', () => {
    expect(nicknameFor(5, '  Kripto   Kedi ')).toBe('Kripto Kedi');
    expect(nicknameFor(5, null)).toBe(defaultNickname(5));
    expect(nicknameFor(5, '   ')).toBe(defaultNickname(5));
    expect(nicknameFor(5, '0x7be1aa30cd')).toBeNull();
    expect(nicknameFor(5, 'a')).toBeNull();
    // nobody can pass for another account's default name; their own is fine
    expect(nicknameFor(5, defaultNickname(6))).toBeNull();
    expect(nicknameFor(5, defaultNickname(5).toLowerCase())).toBe(defaultNickname(5).toLowerCase());
  });
});
