import { Injectable } from '@nestjs/common';
import { type SQL, sql } from 'drizzle-orm';
import { DbContext } from '../../../../shared/db/transaction-context.js';
import { BY_KEY } from '../../domain/segments/catalog.js';
import type { Group } from '../../domain/segments/rule.js';
import type { MonthActivity } from '../../domain/segments/timeline.js';
import type {
  GroupBy,
  GroupRow,
  MetricRef,
  PeopleFilter,
  PeoplePage,
  PeopleStore,
  PersonRecord,
  ProfileInput,
  TierCount,
  TierSample,
} from '../../ports/segments/people-store.js';
import { BASE_FROM, compileRule, metricExpr } from './sql-compiler.js';

const NUMERIC = new Set(['usd', 'count', 'pct', 'score', 'days']);
const CHUNK = 500;

/** pg hands numerics and bigints back as text, dates as text here (cast in the select); the API wants numbers. */
export function present(ref: Pick<MetricRef, 'metric'>, value: unknown): unknown {
  if (value === null || value === undefined) return null;
  const type = BY_KEY.get(ref.metric)?.type;
  if (type && NUMERIC.has(type)) return Number(value);
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return value;
}

/** A column as selected: dates as 'YYYY-MM-DD' text, everything else as it is. */
const selected = (ref: MetricRef): SQL => (BY_KEY.get(ref.metric)?.type === 'date' ? sql`(${metricExpr(ref)})::text` : metricExpr(ref));
const ids = (values: readonly number[]) => sql.join(values.map((v) => sql`${v}`), sql`, `);
const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
const WALLETS = sql`ARRAY(SELECT w.address FROM core.analytics_wallets w WHERE w.person_id = p.id ORDER BY w.added_at, w.address)`;

type Row = Record<string, unknown>;

function record(r: Row): PersonRecord {
  return {
    personId: Number(r.id),
    kind: r.kind === 'app' ? 'app' : 'tracked',
    userId: r.user_id === null || r.user_id === undefined ? null : Number(r.user_id),
    label: (r.label as string | null) ?? null,
    source: String(r.source ?? ''),
    wallets: Array.isArray(r.wallets) ? (r.wallets as string[]) : [],
  };
}

/** CASE over the tiers in order: the first rule a person matches; null when none (a null rule matches no one). */
function tierCase(rules: readonly (Group | null)[]): SQL {
  const whens = rules.flatMap((rule, i) => (rule ? [sql`WHEN (${compileRule(rule)}) THEN ${i}::int`] : []));
  return whens.length ? sql`(CASE ${sql.join(whens, sql` `)} END)` : sql`NULL::int`;
}

/** The per-person keys of a family grouping (correlated on p.id). */
function familyKeys(family: 'category' | 'txtype' | 'protocol'): SQL {
  if (family === 'category') {
    return sql`SELECT DISTINCT k.category AS key FROM core.analytics_token_days f JOIN core.analytics_tokens k ON k.mint = f.mint
      WHERE f.person_id = p.id AND NOT k.is_spam AND k.category IS NOT NULL`;
  }
  if (family === 'txtype') return sql`SELECT DISTINCT a.tx_type AS key FROM core.analytics_activity_days a WHERE a.person_id = p.id`;
  return sql`SELECT DISTINCT a.protocol AS key FROM core.analytics_activity_days a WHERE a.person_id = p.id AND a.protocol <> ''`;
}

@Injectable()
export class SqlPeopleStore implements PeopleStore {
  constructor(private readonly db: DbContext) {}

  private async rows<T = Row>(query: SQL): Promise<T[]> {
    return (await this.db.current().execute(query)).rows as T[];
  }

  private where(filter: PeopleFilter): SQL {
    const parts = [sql`(${compileRule(filter.rule)})`];
    if (filter.scope !== 'all') parts.push(sql`p.kind = ${filter.scope}`);
    const text = filter.search?.text.trim();
    if (text) {
      const like = `%${text.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_')}%`;
      const named = filter.search!.userIds.length ? sql` OR p.user_id IN (${ids(filter.search!.userIds)})` : sql``;
      parts.push(sql`(p.label ILIKE ${like} OR EXISTS (SELECT 1 FROM core.analytics_wallets w WHERE w.person_id = p.id AND w.address ILIKE ${like})${named})`);
    }
    return sql.join(parts, sql` AND `);
  }

  async query(filter: PeopleFilter, columns: readonly MetricRef[], sort: MetricRef, descending: boolean, page: number, size: number): Promise<PeoplePage> {
    const where = this.where(filter);
    const [total] = await this.rows<{ n: number; app: number }>(
      sql`SELECT count(*)::int AS n, (count(*) FILTER (WHERE p.kind = 'app'))::int AS app FROM ${BASE_FROM} WHERE ${where}`,
    );
    const cols = columns.map((c, i) => sql`, ${selected(c)} AS ${sql.raw(`c${i}`)}`);
    const rows = await this.rows(sql`
      SELECT p.id, p.kind, p.user_id, p.label, p.source, ${WALLETS} AS wallets${sql.join(cols, sql``)}
      FROM ${BASE_FROM} WHERE ${where}
      ORDER BY ${metricExpr(sort)} ${sql.raw(descending ? 'DESC' : 'ASC')} NULLS LAST, p.id
      LIMIT ${size} OFFSET ${(page - 1) * size}`);
    return {
      total: total?.n ?? 0,
      appUsers: total?.app ?? 0,
      rows: rows.map((r) => ({ ...record(r), values: columns.map((c, i) => present(c, r[`c${i}`])) })),
    };
  }

  async group(filter: PeopleFilter, by: GroupBy, metric: MetricRef | null, familyMetric: string | null): Promise<GroupRow[]> {
    const where = this.where(filter);
    if ('metric' in by) {
      const key = metricExpr({ metric: by.metric, param: null });
      const value = metric ? metricExpr(metric) : sql`NULL::numeric`;
      const rows = await this.rows<{ key: string | null; people: number; sum: string | null; median: string | null }>(sql`
        SELECT t.key, count(*)::int AS people, sum(t.v)::float8 AS sum, (percentile_cont(0.5) WITHIN GROUP (ORDER BY t.v))::float8 AS median
        FROM (SELECT (${key})::text AS key, (${value})::numeric AS v FROM ${BASE_FROM} WHERE ${where}) t
        GROUP BY t.key ORDER BY people DESC, t.key LIMIT 100`);
      return rows.map((r) => ({ key: r.key ?? 'none', people: r.people, sum: metric ? num(r.sum) : null, median: metric ? num(r.median) : null }));
    }
    const groups = await this.rows<{ key: string; people: number }>(sql`
      SELECT g.key, count(*)::int AS people FROM ${BASE_FROM} JOIN LATERAL (${familyKeys(by.family)}) g ON true
      WHERE ${where} GROUP BY g.key ORDER BY people DESC, g.key LIMIT 50`);
    if (!metric && !familyMetric) return groups.map((g) => ({ ...g, sum: null, median: null }));
    const out: GroupRow[] = [];
    for (const g of groups) {
      // the group's own number when the metric is of the same family (category[<group>].bought_usd), else the metric
      const ref: MetricRef = familyMetric ? { metric: familyMetric, param: g.key } : metric!;
      const [r] = await this.rows<{ sum: string | null; median: string | null }>(sql`
        SELECT sum(t.v)::float8 AS sum, (percentile_cont(0.5) WITHIN GROUP (ORDER BY t.v))::float8 AS median
        FROM (SELECT (${metricExpr(ref)})::numeric AS v FROM ${BASE_FROM}
              WHERE ${where} AND EXISTS (SELECT 1 FROM (${familyKeys(by.family)}) g WHERE g.key = ${g.key})) t`);
      out.push({ key: g.key, people: g.people, sum: num(r?.sum), median: num(r?.median) });
    }
    return out;
  }

  async count(rule: Group): Promise<{ people: number; appUsers: number }> {
    const [row] = await this.rows<{ n: number; app: number }>(
      sql`SELECT count(*)::int AS n, (count(*) FILTER (WHERE p.kind = 'app'))::int AS app FROM ${BASE_FROM} WHERE ${compileRule(rule)}`,
    );
    return { people: row?.n ?? 0, appUsers: row?.app ?? 0 };
  }

  async person(personId: number): Promise<PersonRecord | null> {
    const [row] = await this.rows(sql`SELECT p.id, p.kind, p.user_id, p.label, p.source, ${WALLETS} AS wallets FROM core.analytics_people p WHERE p.id = ${personId}`);
    return row ? record(row) : null;
  }

  async values(personIds: readonly number[], refs: readonly MetricRef[]): Promise<Map<number, unknown[]>> {
    const out = new Map<number, unknown[]>();
    if (!personIds.length) return out;
    const cols = refs.map((c, i) => sql`, ${selected(c)} AS ${sql.raw(`c${i}`)}`);
    for (let i = 0; i < personIds.length; i += CHUNK) {
      const rows = await this.rows(sql`SELECT p.id${sql.join(cols, sql``)} FROM ${BASE_FROM} WHERE p.id IN (${ids(personIds.slice(i, i + CHUNK))})`);
      for (const r of rows) out.set(Number(r.id), refs.map((c, j) => present(c, r[`c${j}`])));
    }
    return out;
  }

  async matches(personId: number, rule: Group): Promise<boolean> {
    const [row] = await this.rows<{ ok: boolean | null }>(sql`SELECT (${compileRule(rule)}) AS ok FROM ${BASE_FROM} WHERE p.id = ${personId}`);
    return row?.ok === true;
  }

  async appUserIds(): Promise<number[]> {
    const rows = await this.rows<{ user_id: string }>(sql`SELECT user_id FROM core.analytics_people WHERE kind = 'app' AND user_id IS NOT NULL`);
    return rows.map((r) => Number(r.user_id));
  }

  async appPeople(): Promise<{ personId: number; userId: number }[]> {
    const rows = await this.rows<{ id: string; user_id: string }>(
      sql`SELECT id, user_id FROM core.analytics_people WHERE kind = 'app' AND user_id IS NOT NULL ORDER BY id`,
    );
    return rows.map((r) => ({ personId: Number(r.id), userId: Number(r.user_id) }));
  }

  async protocols(): Promise<string[]> {
    const rows = await this.rows<{ protocol: string }>(sql`
      SELECT protocol FROM core.analytics_activity_days WHERE protocol <> '' GROUP BY protocol ORDER BY sum(volume_usd) DESC, protocol LIMIT 200`);
    return rows.map((r) => r.protocol);
  }

  async knownTokens(limit: number): Promise<{ symbol: string; name: string; mint: string }[]> {
    // one row per symbol (its biggest token), then the biggest first: the model sees the tokens people ask about
    return this.rows<{ symbol: string; name: string; mint: string }>(sql`
      SELECT symbol, name, mint FROM (
        SELECT DISTINCT ON (upper(symbol)) symbol, name, mint, coalesce(market_cap_usd, liquidity_usd, 0) AS size
        FROM core.analytics_tokens
        WHERE NOT is_spam AND symbol <> '' AND (market_cap_usd IS NOT NULL OR liquidity_usd >= 100000)
        ORDER BY upper(symbol), market_cap_usd DESC NULLS LAST, liquidity_usd DESC NULLS LAST
      ) t ORDER BY size DESC LIMIT ${limit}`);
  }

  async tierCounts(rules: readonly (Group | null)[]): Promise<{ population: { people: number; appUsers: number }; tiers: TierCount[] }> {
    const rows = await this.rows<{ tier: number | null; people: number; app: number }>(sql`
      SELECT t.tier, count(*)::int AS people, (count(*) FILTER (WHERE t.kind = 'app'))::int AS app
      FROM (SELECT p.kind, ${tierCase(rules)} AS tier FROM ${BASE_FROM}) t GROUP BY t.tier`);
    const population = { people: 0, appUsers: 0 };
    const tiers: TierCount[] = [];
    for (const r of rows) {
      population.people += r.people;
      population.appUsers += r.app;
      if (r.tier !== null) tiers.push({ tier: Number(r.tier), people: r.people, appUsers: r.app });
    }
    return { population, tiers: tiers.sort((a, b) => a.tier - b.tier) };
  }

  async tierSamples(rules: readonly (Group | null)[], perTier: number): Promise<TierSample[]> {
    const rows = await this.rows(sql`
      SELECT r.* FROM (
        SELECT s.*, row_number() OVER (PARTITION BY s.tier ORDER BY s.vol DESC, s.id) AS rn
        FROM (SELECT p.id, p.kind, p.user_id, p.label, p.source, ${tierCase(rules)} AS tier,
                     coalesce(m.volume_usd365d, 0)::float8 AS vol, coalesce(m.portfolio_usd, 0)::float8 AS pf
              FROM ${BASE_FROM}) s
        WHERE s.tier IS NOT NULL) r
      WHERE r.rn <= ${perTier} ORDER BY r.tier, r.rn`);
    return rows.map((r) => ({ tier: Number(r.tier), person: record(r), volumeUsd365d: Number(r.vol), portfolioUsd: Number(r.pf) }));
  }

  async assign(rules: readonly Group[]): Promise<{ userId: number; tier: number }[]> {
    if (!rules.length) return [];
    const rows = await this.rows<{ user_id: string; tier: number }>(sql`
      SELECT t.user_id, t.tier FROM (
        SELECT p.user_id, ${tierCase(rules)} AS tier FROM ${BASE_FROM} WHERE p.kind = 'app' AND p.user_id IS NOT NULL) t
      WHERE t.tier IS NOT NULL ORDER BY t.user_id`);
    return rows.map((r) => ({ userId: Number(r.user_id), tier: Number(r.tier) }));
  }

  async profileInputs(personIds: readonly number[], fromMonth: string): Promise<Map<number, ProfileInput>> {
    const out = new Map<number, ProfileInput>();
    for (let i = 0; i < personIds.length; i += CHUNK) {
      const chunk = personIds.slice(i, i + CHUNK);
      for (const id of chunk) out.set(id, { metrics: null, heldByCategory: {}, months: [] });
      const metrics = await this.rows(sql`SELECT * FROM core.analytics_person_metrics WHERE person_id IN (${ids(chunk)})`);
      for (const r of metrics) out.set(Number(r.person_id), { ...out.get(Number(r.person_id))!, metrics: r });
      const held = await this.rows<{ person_id: string; category: string; usd: number }>(sql`
        SELECT h.person_id, k.category, sum(h.value_usd)::float8 AS usd
        FROM core.analytics_holdings h JOIN core.analytics_tokens k ON k.mint = h.mint
        WHERE h.person_id IN (${ids(chunk)}) AND NOT k.is_spam AND k.category IS NOT NULL
          AND (h.wallet, h.day) IN (SELECT h2.wallet, max(h2.day) FROM core.analytics_holdings h2 WHERE h2.person_id = h.person_id GROUP BY h2.wallet)
        GROUP BY h.person_id, k.category`);
      for (const r of held) out.get(Number(r.person_id))!.heldByCategory[r.category] = Number(r.usd) || 0;
      const from = sql`${`${fromMonth}-01`}::date`;
      const tx = await this.rows<{ person_id: string; month: string; n: number }>(sql`
        SELECT person_id, to_char(day, 'YYYY-MM') AS month, sum(tx_count)::int AS n FROM core.analytics_activity_days
        WHERE person_id IN (${ids(chunk)}) AND day >= ${from} GROUP BY 1, 2`);
      const traded = await this.rows<{ person_id: string; month: string; category: string; usd: number }>(sql`
        SELECT f.person_id, to_char(f.day, 'YYYY-MM') AS month, coalesce(k.category, 'uncategorized') AS category,
               sum(f.bought_usd + f.sold_usd)::float8 AS usd
        FROM core.analytics_token_days f LEFT JOIN core.analytics_tokens k ON k.mint = f.mint
        WHERE f.person_id IN (${ids(chunk)}) AND f.day >= ${from} AND NOT coalesce(k.is_spam, false) GROUP BY 1, 2, 3`);
      const months = new Map<string, { month: string; txCount: number; traded: Record<string, number> }>();
      const month = (personId: string, m: string) => {
        const key = `${personId}|${m}`;
        let found = months.get(key);
        if (!found) months.set(key, (found = { month: m, txCount: 0, traded: {} }));
        return found;
      };
      for (const r of tx) month(r.person_id, r.month).txCount = r.n;
      for (const r of traded) month(r.person_id, r.month).traded[r.category] = Number(r.usd) || 0;
      for (const [key, value] of months) out.get(Number(key.split('|')[0]))!.months.push(value as MonthActivity);
    }
    return out;
  }

  async metricsFreshness(): Promise<{ appPeople: number; missing: number; oldest: Date | null; jobRunning: boolean }> {
    const [row] = await this.rows<{ n: number; missing: number; oldest: Date | string | null; running: boolean }>(sql`
      SELECT count(*)::int AS n, (count(*) FILTER (WHERE m.person_id IS NULL))::int AS missing, min(m.computed_at) AS oldest,
             EXISTS (SELECT 1 FROM core.analytics_job_runs r WHERE r.status = 'running' AND r.started_at > now() - interval '3 hours') AS running
      FROM core.analytics_people p LEFT JOIN core.analytics_person_metrics m ON m.person_id = p.id WHERE p.kind = 'app'`);
    const oldest = row?.oldest ?? null;
    return { appPeople: row?.n ?? 0, missing: row?.missing ?? 0, oldest: oldest === null ? null : new Date(oldest), jobRunning: row?.running === true };
  }
}
