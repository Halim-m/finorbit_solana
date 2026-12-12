import { getTableColumns } from 'drizzle-orm';
import { toSnakeCase } from 'drizzle-orm/casing';
import { PgDialect } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';
import { parseQuery } from '../../domain/segments/query-text.js';
import { METRICS } from '../../domain/segments/catalog.js';
import type { Group } from '../../domain/segments/rule.js';
import { analyticsPersonMetrics } from '../analytics.schema.js';
import { compileRule, metricExpr } from './sql-compiler.js';

const dialect = new PgDialect();
const render = (rule: Group) => dialect.sqlToQuery(compileRule(rule));
const flat = (text: string) => text.replace(/\s+/g, ' ');

describe('segment SQL compiler', () => {
  it('reads every scalar from a column the metrics table has', () => {
    const columns = new Set(Object.keys(getTableColumns(analyticsPersonMetrics)).map(toSnakeCase));
    for (const m of METRICS.filter((x) => !x.family)) {
      const text = dialect.sqlToQuery(metricExpr({ metric: m.key, param: null })).sql;
      for (const [, column] of text.matchAll(/\bm\.(\w+)/g)) expect(columns, `${m.key} reads m.${column}`).toContain(column);
    }
    expect(dialect.sqlToQuery(metricExpr({ metric: 'volume_usd_365d', param: null })).sql).toBe('coalesce(m.volume_usd365d, 0)');
  });

  it('reads scalars from the metrics row, counts and dollars as 0 when missing', () => {
    const q = render(parseQuery('portfolio_usd >= 1k AND score_trader > 0.5 AND size_band IN (whale, dolphin) AND kind = app'));
    expect(flat(q.sql)).toBe(
      '(coalesce(m.portfolio_usd, 0) >= $1::numeric) AND (m.score_trader > $2::numeric) AND (m.size_band IN ($3, $4)) AND (p.kind = $5)',
    );
    expect(q.params).toEqual(['1000', '0.5', 'whale', 'dolphin', 'app']);
  });

  it('resolves a category through the token table at query time and never counts spam', () => {
    const q = render(parseQuery('category[meme].bought_usd > 100 WITHIN 30d'));
    const text = flat(q.sql);
    expect(text).toContain('FROM core.analytics_token_days f JOIN core.analytics_tokens k ON k.mint = f.mint');
    expect(text).toContain('NOT k.is_spam AND k.category = $1');
    expect(text).toContain("f.day >= ((now() AT TIME ZONE 'utc')::date - $2::int)");
    expect(q.params).toEqual(['meme', 29, '100']);
  });

  it('adds "nothing before the window" for FIRST, and fixed 365 days for the _365d columns', () => {
    const first = flat(render(parseQuery('FIRST token[JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN].buy_count >= 1 SINCE 2026-11-01')).sql);
    expect(first).toContain('CASE WHEN NOT EXISTS (SELECT 1 FROM core.analytics_token_days f WHERE f.person_id = p.id AND f.mint = $');
    expect(first).toContain('f.day < $');
    const yearly = dialect.sqlToQuery(metricExpr({ metric: 'protocol.volume_usd_365d', param: 'orca' }));
    expect(flat(yearly.sql)).toContain('a.protocol = $1 AND a.day >= ');
    expect(yearly.params).toEqual(['orca', 364]);
  });

  it('reads holdings at each wallet\'s latest close, or the latest close on or before ASOF', () => {
    const now = flat(dialect.sqlToQuery(metricExpr({ metric: 'category.held_usd', param: 'ai' })).sql);
    expect(now).toContain('(h.wallet, h.day) IN ( SELECT h2.wallet, max(h2.day) FROM core.analytics_holdings h2 WHERE h2.person_id = p.id GROUP BY h2.wallet)');
    const past = dialect.sqlToQuery(metricExpr({ metric: 'portfolio_usd', param: null, asOf: '2026-01-31' }));
    expect(flat(past.sql)).toContain('h2.day <= $1::date');
    expect(past.params).toEqual(['2026-01-31']);
    // without ASOF the portfolio is the metrics row
    expect(dialect.sqlToQuery(metricExpr({ metric: 'portfolio_usd', param: null })).sql).toBe('coalesce(m.portfolio_usd, 0)');
  });

  it('turns a NOT into a NULL-safe NOT and an empty group into true', () => {
    expect(render(parseQuery('NOT (tx_count > 0 OR top_protocol = orca)')).sql).toContain('coalesce(NOT (');
    expect(render(parseQuery('')).sql).toBe('true');
  });

  it('binds every value, whatever it holds', () => {
    // straight to the compiler, past the validator: a param or value is a parameter, never SQL text
    const evil = "meme'; drop table core.users; --";
    const q = render({ op: 'and', negate: false, rules: [{ metric: 'category.bought_usd', param: evil, cmp: '>', value: 1 }, { metric: 'top_protocol', param: null, cmp: '=', value: evil }] });
    expect(q.sql).not.toContain('drop table');
    expect(q.params).toContain(evil);
  });
});
