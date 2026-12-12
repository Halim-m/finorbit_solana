import { describe, expect, it } from 'vitest';
import { NATIVE_SOL } from '../categories.js';
import { isDustTransfer, looksLikeBotPage, maxPerDay, syncStart, syncWindows, windowEnd } from './sync-plan.js';

const NOW = new Date('2026-12-12T19:48:37Z');

describe('wallet sync plan', () => {
  it('ends a minute ago on the minute (CoinGecko refuses a future `to`)', () => {
    expect(windowEnd(NOW).toISOString()).toBe('2026-12-12T19:47:00.000Z');
  });

  it('goes back a year the first time, then from a little before where the last sync ended', () => {
    expect(syncStart(null, NOW).toISOString()).toBe('2025-12-12T19:48:37.000Z');
    expect(syncStart(new Date('2026-12-11T03:10:00Z'), NOW).toISOString()).toBe('2026-12-11T02:10:00.000Z');
    // a sync older than a year starts a year back, not further
    expect(syncStart(new Date('2020-01-01T00:00:00Z'), NOW).toISOString()).toBe('2025-12-12T19:48:37.000Z');
  });

  it('splits the range in windows of at most 30 days, newest first, covering it exactly', () => {
    const end = windowEnd(NOW);
    const windows = syncWindows(syncStart(null, NOW), end);
    expect(windows).toHaveLength(13);
    expect(windows[0]!.to).toEqual(end);
    for (const w of windows) expect(w.to.getTime() - w.from.getTime()).toBeLessThanOrEqual(30 * 86_400_000);
    for (let i = 1; i < windows.length; i++) expect(windows[i]!.to).toEqual(windows[i - 1]!.from);
    expect(windows.at(-1)!.from.toISOString()).toBe('2025-12-12T19:48:00.000Z');
    expect(syncWindows(new Date('2026-12-12T10:00:00Z'), end)).toEqual([{ from: new Date('2026-12-12T10:00:00Z'), to: end }]);
    expect(syncWindows(end, end)).toEqual([]);
  });

  it('calls a wallet a bot when its first page has a day of 100+ trades', () => {
    const day = (d: string, n: number) => Array.from({ length: n }, (_, i) => `${d}T${String(i % 24).padStart(2, '0')}:00:00Z`);
    expect(maxPerDay([...day('2026-12-10', 40), ...day('2026-12-11', 99)])).toBe(99);
    expect(looksLikeBotPage([...day('2026-12-10', 40), ...day('2026-12-11', 99)])).toBe(false);
    expect(looksLikeBotPage([...day('2026-12-10', 100)])).toBe(true);
    expect(looksLikeBotPage([])).toBe(false);
  });

  it('drops native SOL dust (fees, tips, poisoning) and zero-amount transfers, keeps real moves', () => {
    expect(isDustTransfer({ mint: NATIVE_SOL, amount: '0.000003878' })).toBe(true);
    expect(isDustTransfer({ mint: NATIVE_SOL, amount: '0.139654749' })).toBe(false);
    expect(isDustTransfer({ mint: 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', amount: '0.0001' })).toBe(false);
    expect(isDustTransfer({ mint: 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', amount: '0' })).toBe(true);
  });
});
