import { describe, expect, it } from 'vitest';
import { botScore, holderScore, lowValueScore, recencyScore, share, sizeBand, traderScore } from './scores.js';

const NOW = new Date('2026-12-12T12:00:00Z');
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000);

describe('scores', () => {
  it('bands portfolio size: shrimp < $1k ≤ fish < $100k ≤ dolphin < $1M ≤ whale', () => {
    expect([0, 999.99, 1_000, 99_999, 100_000, 999_999, 1_000_000].map(sizeBand)).toEqual(['shrimp', 'shrimp', 'fish', 'fish', 'dolphin', 'dolphin', 'whale']);
  });

  it('recency: 1 within 30 days, linear to 0 at a year, 0 without activity', () => {
    expect(recencyScore(daysAgo(0), NOW)).toBe(1);
    expect(recencyScore(daysAgo(30), NOW)).toBe(1);
    expect(recencyScore(daysAgo(164), NOW)).toBe(0.6);
    expect(recencyScore(daysAgo(365), NOW)).toBe(0);
    expect(recencyScore(null, NOW)).toBe(0);
  });

  it('trader: log of yearly swap volume over the portfolio (floored at $100), 10x = 1', () => {
    expect(traderScore(0, 5_000)).toBe(0);
    expect(traderScore(50_000, 5_000)).toBe(1);
    expect(traderScore(500_000, 5_000)).toBe(1);
    expect(traderScore(5_000, 5_000)).toBe(0.2891); // log10(2) / log10(11)
    // an empty portfolio counts as $100
    expect(traderScore(1_000, 0)).toBe(1);
  });

  it('holder: value-weighted days held on the 7 → 180 day ramp', () => {
    const start = daysAgo(365);
    expect(holderScore([], NOW, start)).toBe(0);
    expect(holderScore([{ firstIn: daysAgo(3), valueUsd: 100 }], NOW, start)).toBe(0);
    expect(holderScore([{ firstIn: daysAgo(200), valueUsd: 100 }], NOW, start)).toBe(1);
    // $30k held 180 days outweighs $3 held 1 day
    expect(holderScore([{ firstIn: daysAgo(180), valueUsd: 30_000 }, { firstIn: daysAgo(1), valueUsd: 3 }], NOW, start)).toBeGreaterThan(0.99);
    // bought before the synced history: held at least since its start
    expect(holderScore([{ firstIn: null, valueUsd: 10 }], NOW, start)).toBe(1);
    expect(holderScore([{ firstIn: daysAgo(93.5), valueUsd: 10 }], NOW, start)).toBe(0.5);
  });

  it('low-value activity needs 10 priced trades; bot is the busiest day over 100', () => {
    expect(lowValueScore(9, 9)).toBe(0);
    expect(lowValueScore(10, 4)).toBe(0.4);
    expect(botScore(0)).toBe(0);
    expect(botScore(25)).toBe(0.25);
    expect(botScore(400)).toBe(1);
    expect(share(1, 3)).toBe(0.3333);
    expect(share(1, 0)).toBe(0);
  });
});
