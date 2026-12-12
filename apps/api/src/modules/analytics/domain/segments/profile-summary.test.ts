import { describe, expect, it } from 'vitest';
import { explain } from './explain.js';
import { fromMicros, toMicros } from './money.js';
import { buildSummary, countBand, daysBand, failingLeaves, needText, shareBand, suggestion, usdBand } from './profile-summary.js';
import { conditions, parseRule, valueKey } from './rule.js';
import { buildTimeline, lastMonths } from './timeline.js';

function tree(rule: unknown, values: Record<string, number>) {
  const group = parseRule(rule);
  return explain(group, new Map(conditions(group).map(({ condition, window, asOf }) => [valueKey(condition, { window, asOf }), values[condition.metric] ?? null])));
}

const NOW = new Date('2026-12-03T00:00:00Z');

describe('profile summary', () => {
  it('bands never expose exact numbers', () => {
    expect(usdBand(null)).toBeNull();
    expect([50, 500, 5_000, 50_000, 500_000].map(usdBand)).toEqual(['<$100', '$100–1k', '$1k–10k', '$10k–100k', '$100k+']);
    expect(shareBand(0.04)).toBe('<10%');
    expect(shareBand(0.14)).toBe('10–20%');
    expect(shareBand(1.0)).toBe('90–100%');
    expect(countBand(120)).toBe('100–500');
    expect(daysBand(500)).toBe('1–2 years');
  });

  it('has ranges, tags and category shares', () => {
    const out = buildSummary(
      { portfolio_usd: '5000.00', size_band: 'fish', tx_count: 120, wallet_age_days: 500, active_months: 8, score_trader: '0.7000', score_degen: '0.6', score_defi_native: '0.2' },
      { defi: 2_500, ai: 700, gaming: 10 },
      [],
      NOW,
    );
    expect(out.portfolio).toBe('$1k–10k');
    expect(out.size).toBe('fish');
    expect(out.activity).toEqual({ transactions: '100–500', age: '1–2 years', months: '6–12' });
    expect(out.categories[0]).toEqual({ key: 'defi', share: '50–60%' });
    expect(out.categories).toContainEqual({ key: 'ai', share: '10–20%' });
    // under 1%
    expect(out.categories.every((c) => c.key !== 'gaming')).toBe(true);
    expect(out.tags).toEqual(['Active trader', 'Degen', 'AI enthusiast']);
    expect(JSON.stringify(out)).not.toContain('5000');
    expect(JSON.stringify(out)).not.toContain('2500');
    expect(out.computedAt).toBe('2026-12-03T00:00:00.000Z');
  });

  it('a person without metrics yet has no portfolio band, size or shares', () => {
    const out = buildSummary(null, { ai: 50 }, [], NOW);
    expect(out).toMatchObject({ portfolio: null, size: null, categories: [], chains: [], tags: [], activity: { transactions: null, age: null, months: null } });
  });

  it('names the closest unmet number', () => {
    const rule = { op: 'and', rules: [{ metric: 'tx_count', cmp: '>=', value: 100 }, { metric: 'volume_usd_365d', cmp: '>=', value: 10_000 }] };
    expect(suggestion(7, [tree(rule, { tx_count: 120, volume_usd_365d: 6_000 })])).toEqual({ campaignId: 7, metric: 'Volume (365d)', have: '$1k–10k', need: '$10,000' });
  });

  it('prefers the tier with fewer unmet numbers, then the one closest to its target', () => {
    const two = { op: 'and', rules: [{ metric: 'tx_count', cmp: '>=', value: 100 }, { metric: 'active_months', cmp: '>', value: 12 }] };
    const one = { op: 'and', rules: [{ metric: 'category.bought_usd', param: 'ai', cmp: '>=', value: 1000 }] };
    const hint = suggestion(3, [tree(two, { tx_count: 99, active_months: 11 }), tree(one, { 'category.bought_usd': 10 })]);
    expect(hint).toEqual({ campaignId: 3, metric: 'Bought (USD) · AI', have: '<$100', need: '$1,000' });
  });

  it('gives no suggestion for upper bounds or when nothing is missing', () => {
    const upper = { op: 'and', rules: [{ metric: 'tx_count', cmp: '<=', value: 10 }] };
    expect(suggestion(1, [tree(upper, { tx_count: 50 })])).toBeNull();
    const done = { op: 'and', rules: [{ metric: 'tx_count', cmp: '>=', value: 10 }] };
    expect(suggestion(1, [tree(done, { tx_count: 50 })])).toBeNull();
    const failingOr = { op: 'or', rules: [{ metric: 'tx_count', cmp: '>=', value: 10 }, { metric: 'tx_count', cmp: '>=', value: 20 }] };
    expect(failingLeaves(tree(failingOr, { tx_count: 1 }))).toBeNull();
  });

  it('writes targets in English', () => {
    expect(needText('usd', 1234567.5)).toBe('$1,234,568');
    expect(needText('usd', 2.5)).toBe('$2');
    expect(needText('days', 1500)).toBe('1,500 days');
    expect(needText('pct', 0.8)).toBe('80%');
    expect(needText('count', 12000)).toBe('12,000');
  });
});

describe('profile timeline', () => {
  const now = new Date('2026-11-03T05:00:00Z');

  it('covers the last twelve calendar months, oldest first', () => {
    expect(lastMonths(now)).toEqual(['2025-12', '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11']);
    expect(lastMonths(new Date('2026-01-31T00:00:00Z'), 2)).toEqual(['2025-12', '2026-01']);
  });

  it('shows coarse shares of the month, never amounts, and keeps uncategorized out of the list', () => {
    const t = buildTimeline(
      [
        { month: '2026-10', txCount: 42, traded: { ai: 640, defi: 230, uncategorized: 130 } },
        { month: '2026-11', txCount: 0, traded: {} },
      ],
      now,
    );
    expect(t).toHaveLength(12);
    expect(t[10]).toEqual({ month: '2026-10', activity: '10–50', categories: [{ key: 'ai', share: 0.65 }, { key: 'defi', share: 0.25 }] });
    expect(t[11]).toEqual({ month: '2026-11', activity: null, categories: [] });
    expect(t[0]).toEqual({ month: '2025-12', activity: null, categories: [] });
  });
});

describe('money', () => {
  it('keeps budgets exact', () => {
    expect(toMicros('12.5')).toBe(12_500_000n);
    expect(toMicros('0.000001')).toBe(1n);
    expect(toMicros('1e3')).toBeNull();
    expect(fromMicros(toMicros('0.1')! * 3n)).toBe('0.3');
    expect(fromMicros(0n)).toBe('0');
  });
});
