import { describe, expect, it } from 'vitest';
import { explain, flatten } from './explain.js';
import { formatRule, parseField, parseQuery } from './query-text.js';
import { type Condition, conditions, type Group, parseRule, resolve, RuleError, valueKey } from './rule.js';

const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN';
const BONK = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
// a mint starting with a digit reads as a number to the tokenizer outside brackets
const DIGIT_MINT = '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R';

const ROUND_TRIP = [
  'volume_usd_365d >= 10000 AND category[meme].distinct_tokens_bought >= 5',
  '(top_protocol = raydium OR size_band IN (whale, dolphin)) AND tx_count > 3',
  'NOT txtype[transfer].tx_count > 0 OR kind = app',
  'last_seen AFTER 2026-01-01 AND NOT (score_trader > 0.5 AND source IN (top_holder, top_trader))',
  'protocol[raydium-clmm].volume_usd >= 1500000',
  `token[${JUP}].held_usd >= 100 AND token[${BONK}].buy_count >= 2 WITHIN 30d`,
  `token[${DIGIT_MINT}].realized_pnl_usd > 0`,
  'realized_pnl_usd < -100',
  // windows
  'category[ai].bought_usd >= 100 WITHIN 75d',
  'WITHIN 75d (category[ai].bought_usd >= 100 AND txtype[swap].tx_count >= 5) AND size_band = whale',
  'FIRST category[ai].buy_count >= 1 WITHIN 30d',
  'txtype[swap].volume_usd > 1000 BETWEEN 2026-03-01 AND 2026-04-30',
  'category[ai].held_usd >= 500 ASOF 2026-01-31',
  'portfolio_usd >= 1000 ASOF 2026-01-31',
  'NOT WITHIN 30d (tx_count > 0)',
  'tx_count >= 3 SINCE 2026-01-01',
  'txtype[swap].volume_usd > 1000 UNTIL 2026-06-30',
  'SINCE 2026-01-01 (category[ai].bought_usd >= 20 AND portfolio_usd >= 1000 AND score_trader > 0.5)',
  'BETWEEN 2026-01-01 AND 2026-03-31 (active_months >= 2 AND FIRST txtype[swap].tx_count >= 1)',
  'WITHIN 60d ()',
];

describe('text form', () => {
  it.each(ROUND_TRIP)('round-trips %s', (text) => {
    const rule = parseQuery(text);
    expect(parseQuery(formatRule(rule))).toEqual(rule);
  });

  it('writes the canonical form back', () => {
    expect(formatRule(parseQuery('volume_usd_365d>10k and category[meme].bought_usd >= 1.5k'))).toBe(
      'volume_usd_365d > 10000 AND category[meme].bought_usd >= 1500',
    );
    expect(formatRule(parseQuery(`token[${DIGIT_MINT}].held_usd >= 1m`))).toBe(`token[${DIGIT_MINT}].held_usd >= 1000000`);
  });

  it('reads suffixes and flattens same-operator groups, but never a windowed one', () => {
    const rule = parseQuery('tx_count > 1k AND (wallet_count >= 2 AND active_months >= 2)');
    expect(rule.op).toBe('and');
    expect(rule.rules).toHaveLength(3);
    expect((rule.rules[0] as Condition).value).toBe(1000);
    const windowed = parseQuery('tx_count > 1 AND WITHIN 7d (txtype[swap].tx_count > 1 AND txtype[transfer].tx_count > 1)');
    expect(windowed.rules).toHaveLength(2);
    expect((windowed.rules[1] as Group).window).toEqual({ lastDays: 7 });
  });

  it.each([
    ['size_band > 3', 'cannot be used'],
    ['category.bought_usd > 5', 'must be chosen'],
    ['category[memes].bought_usd > 5', "unknown category 'memes' (did you mean: meme)"],
    ['txtype[bridge].tx_count > 5', "unknown transaction type 'bridge'"],
    ['token[0xabc].held_usd > 5', 'not a Solana mint'],
    ['protocol[Raydium!].tx_count > 5', 'not a DEX name'],
    ['size_band = kraken', "unknown size_band 'kraken'"],
    ['kind = robot', "unknown kind 'robot'"],
    ['portfolio_usd[ai] > 1', "expected 'dot'"],
    ['foo = 1', 'unknown metric'],
    ['tx_count > abc', 'number'],
    ['(tx_count > 1', 'expected'],
    ['size_band = whale WITHIN 30d', 'takes no time window'],
    ['FIRST category[ai].buy_count >= 1 UNTIL 2026-01-01', 'window with a start'],
    ['UNTIL 2026-01-01 (FIRST tx_count >= 1)', 'window with a start'],
    ['FIRST category[ai].bought_usd > 5 WITHIN 30d', 'FIRST'],
    ['FIRST category[ai].buy_count > 0', 'needs a time window'],
    ['category[ai].held_usd > 5 WITHIN 30d', 'takes no time window'],
    ['category[ai].bought_usd > 5 ASOF 2026-01-01', 'ASOF'],
    ['tx_count > 1 BETWEEN 2026-05-01 AND 2026-04-01', 'start cannot be after the end'],
    ['tx_count > 1 WITHIN 0d', 'number of days'],
    ['tx_count > 1 WITHIN 1.5d', 'whole number'],
    ['volume_usd_365d > 1 WITHIN 30d', 'takes no time window'],
  ])('explains %s', (text, needle) => {
    expect(() => parseQuery(text)).toThrow(RuleError);
    expect(() => parseQuery(text)).toThrow(needle);
  });

  it('limits nesting depth and the number of conditions', () => {
    let node: Record<string, unknown> = { op: 'and', rules: [{ metric: 'tx_count', cmp: '>', value: 1 }] };
    for (let i = 0; i < 8; i++) node = { op: 'and', rules: [node] };
    expect(() => parseRule(node)).toThrow('levels deep');
    const many = { op: 'or', rules: Array.from({ length: 61 }, () => ({ metric: 'tx_count', cmp: '>', value: 1 })) };
    expect(() => parseRule(many)).toThrow('at most 60 conditions');
  });

  it('splits a field into metric and param, in both written forms', () => {
    expect(parseField('category[ai].bought_usd')).toEqual(['category.bought_usd', 'ai']);
    expect(parseField(`token[${JUP}].held_usd`)).toEqual(['token.held_usd', JUP]);
    expect(parseField('txtype.tx_count|swap|')).toEqual(['txtype.tx_count', 'swap']);
    expect(parseField('portfolio_usd')).toEqual(['portfolio_usd', null]);
  });

  it('keeps a stored rule as it was, contract nulls included', () => {
    const stored = { op: 'or', negate: false, rules: [{ metric: 'tx_count', cmp: '>', value: 3, param: null }] };
    expect(parseRule(stored)).toEqual(stored);
    expect(parseRule({ op: 'and', negate: null, window: null, rules: [{ metric: 'tx_count', cmp: '>', value: '3', param: null, window: null, first: null, asOf: null }] }))
      .toEqual({ op: 'and', negate: false, rules: [{ metric: 'tx_count', cmp: '>', value: 3, param: null }] });
  });
});

describe('a period over the whole rule', () => {
  it('counts events inside it, reads holdings on its last day and leaves profile numbers alone', () => {
    const rule = parseQuery(
      'BETWEEN 2026-01-01 AND 2026-03-31 (category[ai].bought_usd >= 20 AND category[ai].held_usd >= 100 AND portfolio_usd >= 1k AND score_trader > 0.5 AND active_months >= 2)',
    );
    const range = { from: '2026-01-01', to: '2026-03-31' };
    expect(conditions(rule).map(({ condition, ...r }) => [condition.metric, r])).toEqual([
      ['category.bought_usd', { window: range }],
      ['category.held_usd', { asOf: '2026-03-31' }],
      ['portfolio_usd', { asOf: '2026-03-31' }],
      ['score_trader', {}],
      ['active_months', { window: range }],
    ]);
  });

  it('keeps holdings current when the period runs to today, and a condition of its own wins', () => {
    const held = { metric: 'category.held_usd', param: 'ai', cmp: '>=', value: 1 };
    expect(resolve(held, { lastDays: 30 })).toEqual({});
    expect(resolve(held, { from: '2026-01-01' })).toEqual({});
    expect(resolve({ ...held, asOf: '2025-12-31' }, { to: '2026-03-31' })).toEqual({ asOf: '2025-12-31' });
    const rule = parseQuery('WITHIN 90d (tx_count > 0 AND category[ai].bought_usd >= 20 WITHIN 7d)');
    expect(conditions(rule).map((c) => valueKey(c.condition, c))).toEqual(['tx_count||90d', 'category.bought_usd|ai|7d']);
  });

  it('accepts open-ended windows in JSON and refuses an empty one', () => {
    expect(parseRule({ op: 'and', window: { from: '2026-01-01' }, rules: [] }).window).toEqual({ from: '2026-01-01' });
    expect(parseRule({ op: 'and', window: { to: '2026-01-01', from: '' }, rules: [] }).window).toEqual({ to: '2026-01-01' });
    expect(() => parseRule({ op: 'and', window: { from: '', to: '' }, rules: [] })).toThrow('a start or end date');
  });
});

describe('explain', () => {
  it('gives every condition its effective window, the nearest one winning', () => {
    const rule = parseQuery('WITHIN 75d (category[ai].bought_usd >= 100 AND txtype[swap].tx_count >= 5 WITHIN 7d)');
    expect(conditions(rule).map((c) => valueKey(c.condition, c))).toEqual(['category.bought_usd|ai|75d', 'txtype.tx_count|swap|7d']);
  });

  it('annotates each condition with its value and verdict, negation included, and lists them flat', () => {
    const rule = parseQuery('WITHIN 30d (category[ai].bought_usd >= 100) AND NOT size_band IN (whale)');
    const values = new Map<string, unknown>([
      ['category.bought_usd|ai|30d', 150],
      ['size_band|', 'fish'],
    ]);
    const out = explain(rule, values) as { pass: boolean; rules: { pass: boolean }[] };
    expect(out.pass).toBe(true);
    expect(out.rules.map((r) => r.pass)).toEqual([true, true]);
    expect(flatten(explain(rule, values))).toEqual([
      { text: 'category[ai].bought_usd >= 100 WITHIN 30d', actual: 150, pass: true },
      { text: 'size_band IN (whale)', actual: 'fish', pass: false },
    ]);
  });

  it('reads an unknown value as no match, and NOT IN of nothing as a match', () => {
    const rule = parseQuery('top_category IN (meme) AND top_protocol NOT IN (orca)');
    const out = explain(rule, new Map()) as { rules: { pass: boolean }[] };
    expect(out.rules.map((r) => r.pass)).toEqual([false, true]);
  });
});
