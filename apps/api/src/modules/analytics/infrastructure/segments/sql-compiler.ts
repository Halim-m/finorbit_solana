import { type SQL, sql } from 'drizzle-orm';
import { toCamelCase, toSnakeCase } from 'drizzle-orm/casing';
import { BY_KEY, type Metric } from '../../domain/segments/catalog.js';
import { type Condition, isGroup, resolve, type RuleNode, type Window } from '../../domain/segments/rule.js';
import type { MetricRef } from '../../ports/segments/people-store.js';

/**
 * Rule tree -> SQL predicate over one person (port of the original `sql-compiler.ts`), Solana edition:
 *
 *   p = core.analytics_people, m = core.analytics_person_metrics (LEFT JOIN: a person without metrics yet has nulls)
 *
 * Scalars are columns of `m` (named as the catalog keys). Families and windows read the daily facts
 * (`analytics_token_days`, `analytics_activity_days`), a token's category resolved through `analytics_tokens.category`
 * at query time, so re-labelling a token fixes every window at once. Holdings read `analytics_holdings`: each wallet's
 * latest close, or its latest close on or before an ASOF day.
 *
 * Family numbers are wrapped in COALESCE(…, 0): a person with no meme rows bought $0 of meme, so "< 100" matches them
 * and ">= 100" does not. Scalar numbers that are NULL (no metrics yet) match nothing, except counts and dollar sums,
 * which read as 0. Every value is a bound parameter; only fixed identifiers are written into the SQL text.
 */

/** The metrics column of a scalar key, as drizzle's snake_case names it ('volume_usd_365d' -> 'volume_usd365d'). */
export const metricsColumn = (key: string): string => toSnakeCase(toCamelCase(key));

export const BASE_FROM = sql`core.analytics_people p LEFT JOIN core.analytics_person_metrics m ON m.person_id = p.id`;

/** Today's UTC calendar day, the one "last N days" counts back from. */
export const TODAY = sql.raw(`(now() AT TIME ZONE 'utc')::date`);

/** The first UTC day of a window, if it has one. "Last N days" = today and the N-1 days before it. */
const windowStart = (w: Window): SQL | null =>
  'lastDays' in w ? sql`(${TODAY} - ${w.lastDays - 1}::int)` : w.from !== undefined ? sql`${w.from}::date` : null;

/** Both ends included; an open end is unbounded. */
function inWindow(column: SQL, w: Window): SQL {
  const start = windowStart(w);
  const end = !('lastDays' in w) && w.to !== undefined ? sql`${column} <= ${w.to}::date` : null;
  if (start && end) return sql`${column} >= ${start} AND ${end}`;
  return start ? sql`${column} >= ${start}` : (end ?? sql`true`);
}
/** "Nothing of it before the window": the rule validator only lets "first" through on a window with a start. */
const beforeWindow = (column: SQL, w: Window): SQL => sql`${column} < ${windowStart(w) ?? sql`'-infinity'::date`}`;
const within = (column: SQL, w: Window | undefined): SQL => (w ? sql` AND ${inWindow(column, w)}` : sql``);

/** Aggregates of the token daily facts (alias f), and what "it happened" means for "first". */
const TOKEN_FACTS: Record<string, { agg: string; happened: string }> = {
  distinct_tokens_bought: { agg: 'count(DISTINCT f.mint) FILTER (WHERE f.buy_count > 0)', happened: 'f.buy_count > 0' },
  distinct_tokens_traded: { agg: 'count(DISTINCT f.mint)', happened: 'true' },
  bought_usd: { agg: 'sum(f.bought_usd)', happened: 'f.buy_count > 0' },
  sold_usd: { agg: 'sum(f.sold_usd)', happened: 'f.sell_count > 0' },
  net_invested_usd: { agg: 'sum(f.bought_usd) - sum(f.sold_usd)', happened: 'true' },
  buy_count: { agg: 'sum(f.buy_count)', happened: 'f.buy_count > 0' },
  sell_count: { agg: 'sum(f.sell_count)', happened: 'f.sell_count > 0' },
  transfer_count: { agg: 'sum(f.transfer_in_count + f.transfer_out_count)', happened: 'f.transfer_in_count + f.transfer_out_count > 0' },
  inflow_usd: { agg: 'sum(f.inflow_usd)', happened: 'true' },
  outflow_usd: { agg: 'sum(f.outflow_usd)', happened: 'true' },
};

/** category[key] and token[mint] numbers from the token daily facts. */
function tokenFacts(m: Metric, ref: MetricRef): SQL {
  const facts = TOKEN_FACTS[m.column]!;
  const scope =
    m.family === 'category'
      ? sql`FROM core.analytics_token_days f JOIN core.analytics_tokens k ON k.mint = f.mint
            WHERE f.person_id = p.id AND NOT k.is_spam AND k.category = ${ref.param}`
      : sql`FROM core.analytics_token_days f WHERE f.person_id = p.id AND f.mint = ${ref.param}`;
  const value = sql`coalesce((SELECT ${sql.raw(facts.agg)} ${scope}${within(sql.raw('f.day'), ref.window)}), 0)`;
  if (!ref.first || !ref.window) return value;
  // nothing of it before the window: "bought meme for the first time in the last 30 days"
  const before = sql`NOT EXISTS (SELECT 1 ${scope} AND ${beforeWindow(sql.raw('f.day'), ref.window)} AND ${sql.raw(facts.happened)})`;
  return sql`(CASE WHEN ${before} THEN ${value} ELSE 0 END)`;
}

/** Transactions and volume from the activity daily facts (alias a): every type, one tx type, or one DEX. */
function activity(m: Metric, ref: MetricRef): SQL {
  const agg = m.column.startsWith('volume_usd') || m.key === 'total_volume_usd' ? 'sum(a.volume_usd)' : 'sum(a.tx_count)';
  const key = m.family === 'txtype' ? sql` AND a.tx_type = ${ref.param}` : m.family === 'protocol' ? sql` AND a.protocol = ${ref.param}` : sql``;
  const scope = sql`FROM core.analytics_activity_days a WHERE a.person_id = p.id${key}`;
  const window: Window | undefined = m.column.endsWith('_365d') ? { lastDays: 365 } : ref.window;
  const value = sql`coalesce((SELECT ${sql.raw(agg)} ${scope}${within(sql.raw('a.day'), window)}), 0)`;
  if (!ref.first || !window) return value;
  return sql`(CASE WHEN NOT EXISTS (SELECT 1 ${scope} AND ${beforeWindow(sql.raw('a.day'), window)} AND a.tx_count > 0) THEN ${value} ELSE 0 END)`;
}

/** Profile numbers the daily activity can tell for any window: active months, first and last day. */
function profileWindowed(m: Metric, w: Window): SQL {
  const scope = sql`FROM core.analytics_activity_days a WHERE a.person_id = p.id AND a.tx_count > 0 AND ${inWindow(sql.raw('a.day'), w)}`;
  if (m.key === 'active_months') return sql`coalesce((SELECT count(DISTINCT date_trunc('month', a.day))::int ${scope}), 0)`;
  if (m.key === 'first_seen') return sql`(SELECT min(a.day) ${scope})`;
  return sql`(SELECT max(a.day) ${scope})`;
}

const PROFILE_WINDOWED = new Set(['active_months', 'first_seen', 'last_seen']);

/** Each of the person's wallets at its latest close, or its latest close on or before `day`. */
const latestCloses = (day: string | undefined) => sql`(h.wallet, h.day) IN (
  SELECT h2.wallet, max(h2.day) FROM core.analytics_holdings h2
  WHERE h2.person_id = p.id${day ? sql` AND h2.day <= ${day}::date` : sql``} GROUP BY h2.wallet)`;

/** Holdings: portfolio value on a past day, a category's value or token count, one token's value. */
function holdings(m: Metric, ref: MetricRef): SQL {
  const latest = latestCloses(ref.asOf);
  if (m.key === 'portfolio_usd') {
    return sql`coalesce((SELECT sum(h.value_usd) FROM core.analytics_holdings h LEFT JOIN core.analytics_tokens k ON k.mint = h.mint
      WHERE h.person_id = p.id AND NOT coalesce(k.is_spam, false) AND ${latest}), 0)`;
  }
  if (m.family === 'token') {
    return sql`coalesce((SELECT sum(h.value_usd) FROM core.analytics_holdings h WHERE h.person_id = p.id AND h.mint = ${ref.param} AND ${latest}), 0)`;
  }
  const agg = m.column === 'held_usd' ? 'sum(h.value_usd)' : 'count(DISTINCT h.mint) FILTER (WHERE h.amount > 0)';
  return sql`coalesce((SELECT ${sql.raw(agg)} FROM core.analytics_holdings h JOIN core.analytics_tokens k ON k.mint = h.mint
    WHERE h.person_id = p.id AND NOT k.is_spam AND k.category = ${ref.param} AND ${latest}), 0)`;
}

/** The SQL value of one metric for the person row in scope (aliases p and m). */
export function metricExpr(ref: MetricRef): SQL {
  const m = BY_KEY.get(ref.metric);
  if (!m) throw new Error(`unknown metric ${ref.metric}`);
  // held_usd / distinct_tokens_held always read the closes; portfolio_usd only on a past day (else the metrics row)
  if (m.asOf && (ref.asOf || m.family)) return holdings(m, ref);
  if (m.family === 'category' || (m.family === 'token' && m.column !== 'realized_pnl_usd')) return tokenFacts(m, ref);
  if (m.family === 'token') {
    return sql`coalesce((SELECT sum(t.realized_usd) FROM core.analytics_token_pnl t WHERE t.person_id = p.id AND t.mint = ${ref.param}), 0)`;
  }
  if (m.family) return activity(m, ref);
  if (ref.window && PROFILE_WINDOWED.has(m.key)) return profileWindowed(m, ref.window);
  if (ref.window && (m.key === 'total_volume_usd' || m.key === 'tx_count')) return activity(m, ref);
  switch (m.key) {
    case 'kind':
      return sql`p.kind`;
    case 'source':
      return sql`p.source`;
    case 'wallet_count':
      return sql`(SELECT count(*)::int FROM core.analytics_wallets w WHERE w.person_id = p.id)`;
    case 'inactive_days':
      return sql`(${TODAY} - m.last_seen)`;
    default: {
      const column = sql.raw(`m.${metricsColumn(m.column)}`);
      return m.type === 'usd' || m.type === 'count' ? sql`coalesce(${column}, 0)` : column;
    }
  }
}

const list = (values: readonly unknown[]) => sql.join(values.map((v) => sql`${v}`), sql`, `);
const escapeLike = (text: string) => text.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_');
const OPS: Readonly<Record<string, string>> = { '=': '=', '!=': '<>', '>': '>', '>=': '>=', '<': '<', '<=': '<=' };

function conditionSql(c: Condition, inherited: Window | undefined): SQL {
  const m = BY_KEY.get(c.metric)!;
  const v = c.value;
  const reading = resolve(c, inherited);
  const expr = metricExpr({ metric: c.metric, param: c.param, first: c.first, window: reading.window, asOf: reading.asOf });
  if (m.type === 'list') {
    const values = (Array.isArray(v) ? v : [v]).map(String);
    if (c.cmp === 'has') return sql`${String(v)} = ANY(${expr})`;
    if (c.cmp === 'not_has') return sql`NOT (${String(v)} = ANY(${expr}))`;
    if (c.cmp === 'has_any') return sql`${expr} && ARRAY[${list(values)}]::text[]`;
    return sql`${expr} @> ARRAY[${list(values)}]::text[]`;
  }
  if (m.type === 'text' && (c.cmp === 'contains' || c.cmp === 'not_contains')) {
    const like = sql`${expr} ILIKE ${`%${escapeLike(String(v))}%`} ESCAPE '\\'`;
    return c.cmp === 'contains' ? like : sql`(${expr} IS NULL OR NOT (${like}))`;
  }
  if (c.cmp === 'in') return sql`${expr} IN (${list(v as unknown[])})`;
  if (c.cmp === 'not_in') return sql`(${expr} IS NULL OR ${expr} NOT IN (${list(v as unknown[])}))`;
  if (m.type === 'date') return c.cmp === 'before' ? sql`${expr} < ${String(v)}::date` : sql`${expr} >= ${String(v)}::date`;
  const value = typeof v === 'number' ? sql`${String(v)}::numeric` : sql`${v}`;
  const op = OPS[c.cmp];
  if (!op) throw new Error(`unknown operator ${c.cmp}`);
  return sql`${expr} ${sql.raw(op)} ${value}`;
}

/** The rule as a predicate on one person (aliases p and m). */
export function compileRule(node: RuleNode, inherited?: Window): SQL {
  if (!isGroup(node)) return conditionSql(node, inherited);
  const window = node.window ?? inherited;
  if (!node.rules.length) return node.negate ? sql`false` : sql`true`;
  const parts = node.rules.map((r) => sql`(${compileRule(r, window)})`);
  const clause = sql.join(parts, node.op === 'and' ? sql` AND ` : sql` OR `);
  // NULL-safe NOT: a condition that is unknown for a person must not flip to a match
  return node.negate ? sql`coalesce(NOT (${clause}), false)` : clause;
}
