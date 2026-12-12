import type { AnalyticsCatalog } from '@finscope/contracts';
import { describe, expect, it } from 'vitest';
import { cleanRule, countConditions, defaultCondition, emptyRule, enumOptions, opsFor, ruleComplete, switchMetric, switchOp, windowLabel, type Metric } from './rule';

const metric = (key: string, type: Metric['type'], extra: Partial<Metric> = {}): Metric => ({
  key, label: key, group: 'g', type, desc: '', family: null, windowed: false, firstable: false, asOf: false, ...extra,
});
const portfolio = metric('portfolio_usd', 'usd', { asOf: true });
const bought = metric('category.bought_usd', 'usd', { family: 'category', windowed: true });
const buys = metric('category.buy_count', 'count', { family: 'category', windowed: true, firstable: true });
const held = metric('token.held_usd', 'usd', { family: 'token', asOf: true });
const band = metric('size_band', 'enum');
const catalog: AnalyticsCatalog = {
  metrics: [portfolio, bought, buys, held, band],
  ops: { usd: ['=', '!=', '>', '>=', '<', '<='], count: ['=', '>='], enum: ['=', '!=', 'in', 'not_in'] },
  categories: [{ key: 'meme', label: 'Meme' }, { key: 'ai', label: 'AI' }],
  txTypes: ['swap', 'transfer'],
  protocols: ['raydium', 'orca'],
  sizeBands: ['shrimp', 'fish', 'dolphin', 'whale'],
};

describe('conditions', () => {
  it('starts a condition with >= and the family\'s first param', () => {
    expect(defaultCondition(bought, catalog)).toEqual({ metric: 'category.bought_usd', cmp: '>=', value: '', param: 'meme' });
    expect(defaultCondition(held, catalog)).toEqual({ metric: 'token.held_usd', cmp: '>=', value: '', param: '' });
    expect(defaultCondition(band, catalog)).toEqual({ metric: 'size_band', cmp: '=', value: 'shrimp' });
  });

  it('falls back to the type\'s operators when the catalog has none', () => {
    expect(opsFor(metric('x', 'date'), catalog)).toEqual(['after', 'before']);
    expect(opsFor(metric('size_band', 'enum'), { ops: { size_band: ['='] } })).toEqual(['=']);
  });

  it('keeps the param, operator, value and window when switching within a family', () => {
    const c = { metric: 'category.bought_usd', param: 'ai', cmp: '>', value: 100, window: { lastDays: 30 } };
    const next = metric('category.sold_usd', 'usd', { family: 'category', windowed: true });
    expect(switchMetric(c, next, bought, catalog)).toEqual({ metric: 'category.sold_usd', param: 'ai', cmp: '>', value: 100, window: { lastDays: 30 } });
    // a holding is not windowed: the window goes
    expect(switchMetric(c, portfolio, bought, catalog)).toEqual({ metric: 'portfolio_usd', cmp: '>', value: 100 });
  });

  it('turns a value into a list and back with the operator', () => {
    const c = { metric: 'size_band', cmp: '=', value: 'whale' };
    expect(switchOp(c, 'in')).toEqual({ metric: 'size_band', cmp: 'in', value: ['whale'] });
    expect(switchOp({ ...c, cmp: 'in', value: ['fish', 'whale'] }, '=')).toEqual({ metric: 'size_band', cmp: '=', value: 'fish' });
    expect(switchOp({ ...c, value: '' }, 'in').value).toEqual([]);
  });

  it('labels enum values from the catalog', () => {
    expect(enumOptions(metric('top_category', 'enum'), catalog)).toEqual([{ value: 'meme', label: 'Meme' }, { value: 'ai', label: 'AI' }]);
    expect(enumOptions(metric('kind', 'enum'), catalog).map((o) => o.value)).toEqual(['app', 'tracked']);
  });
});

describe('rules', () => {
  it('is complete only when every condition has a value and a param', () => {
    expect(ruleComplete(emptyRule())).toBe(true);
    expect(ruleComplete({ op: 'and', rules: [{ metric: 'portfolio_usd', cmp: '>=', value: '' }] })).toBe(false);
    expect(ruleComplete({ op: 'and', rules: [{ metric: 'token.held_usd', param: '', cmp: '>=', value: 5 }] })).toBe(false);
    expect(ruleComplete({ op: 'or', rules: [{ op: 'and', rules: [{ metric: 'size_band', cmp: 'in', value: [] }] }] })).toBe(false);
    expect(ruleComplete({ op: 'and', rules: [{ metric: 'portfolio_usd', cmp: '>=', value: 0 }] })).toBe(true);
  });

  it('counts conditions through nested groups', () => {
    expect(countConditions({ op: 'and', rules: [{ metric: 'a', cmp: '=', value: 1 }, { op: 'or', rules: [{ metric: 'b', cmp: '=', value: 1 }, { metric: 'c', cmp: '=', value: 1 }] }] })).toBe(3);
  });

  it('describes windows', () => {
    expect(windowLabel({ lastDays: 30 })).toBe('last 30 days');
    expect(windowLabel({ from: '2026-01-01', to: '2026-03-31' })).toBe('2026-01-01 – 2026-03-31');
    expect(windowLabel({ from: '2026-01-01' })).toBe('since 2026-01-01');
    expect(windowLabel({ to: '2026-06-30' })).toBe('until 2026-06-30');
  });

  it('drops empty keys before sending', () => {
    expect(cleanRule({ op: 'and', negate: false, window: null, rules: [{ metric: 'a', param: null, cmp: '=', value: 1, first: false, window: null, asOf: null }] }))
      .toEqual({ op: 'and', rules: [{ metric: 'a', cmp: '=', value: 1 }] });
  });
});
