import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRateLimiter } from './memory-rate-limiter.js';

describe('MemoryRateLimiter', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('lets `limit` calls through per window, then refuses', async () => {
    const limiter = new MemoryRateLimiter();
    const results = [];
    for (let i = 0; i < 4; i++) results.push(await limiter.hit('k', 3, 60));
    expect(results).toEqual([true, true, true, false]);
  });

  it('keeps keys apart and forgets after the window', async () => {
    const limiter = new MemoryRateLimiter();
    for (let i = 0; i < 3; i++) await limiter.hit('a', 3, 60);
    expect(await limiter.hit('b', 3, 60)).toBe(true);
    vi.advanceTimersByTime(61_000);
    expect(await limiter.hit('a', 3, 60)).toBe(true);
  });
});
