import { Inject, Injectable } from '@nestjs/common';
import { sql, type SQL } from 'drizzle-orm';
import type { AnalyticsOverview, DataPage, PersonDetail, PersonRow } from '@finscope/contracts';
import { DB, type Database } from '../../../../shared/db/tokens.js';
import { STABLE_MINTS } from '../../domain/categories.js';
import { UNCATEGORIZED } from '../../domain/data/person-metrics.js';
import type { ActivityRow, AnalyticsReader, DataTable } from '../../ports/data/analytics-reader.js';

const PAGE = 50;
const TEXT_METRICS = new Set(['size_band', 'top_category', 'top_protocol']);
type Row = Record<string, unknown>;
const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
const int = (v: unknown): number => Number(v ?? 0);
const iso = (v: unknown): string | null => (v === null || v === undefined ? null : new Date(v as string).toISOString());
const dayText = (v: unknown): string | null => (v === null || v === undefined ? null : typeof v === 'string' ? v.slice(0, 10) : new Date(v as Date).toISOString().slice(0, 10));

/** A data browser row: the listed columns, times as ISO strings. */
const cells = (columns: string[], r: Row) => Object.fromEntries(columns.map((c) => [c, c === 'at' || c.endsWith('At') ? iso(r[c]) : (r[c] ?? null)]));

/** The latest close of each wallet (of one person when `person` is given), as a subquery of holdings rows. */
const latestHoldings = (person: number | null) => sql`
  select h.* from core.analytics_holdings h
  join (select wallet, max(day) as day from core.analytics_holdings ${person === null ? sql`` : sql`where person_id = ${person}`} group by wallet) l
    on l.wallet = h.wallet and l.day = h.day
  ${person === null ? sql`` : sql`where h.person_id = ${person}`}`;

/** The person's display name: nickname for an account, the tracked label otherwise. */
const personLabel = sql`coalesce(p.label, case when p.kind = 'app' then 'Account #' || p.user_id else 'Wallet' end)`;

interface TableSpec {
  columns: string[];
  /** the select, given the search clause and paging */
  query: (q: string | null) => { rows: SQL; count: SQL };
}

const like = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/** The data browser's tables: what each shows, how it is searched and sorted. Numbers come back as numbers. */
const TABLES: Record<DataTable, TableSpec> = {
  tokens: {
    columns: ['mint', 'symbol', 'name', 'category', 'categorySource', 'isSpam', 'spamSource', 'priceUsd', 'liquidityUsd', 'marketCapUsd', 'gtScore', 'coinId', 'categories', 'updatedAt'],
    query: (q) => {
      const where = q ? sql`where mint = ${q} or symbol ilike ${like(q)} or name ilike ${like(q)}` : sql``;
      return {
        rows: sql`select mint, symbol, name, category, category_source as "categorySource", is_spam as "isSpam", spam_source as "spamSource",
          price_usd::float8 as "priceUsd", liquidity_usd::float8 as "liquidityUsd", market_cap_usd::float8 as "marketCapUsd", gt_score::float8 as "gtScore",
          coin_id as "coinId", categories, updated_at as "updatedAt"
          from core.analytics_tokens ${where} order by liquidity_usd desc nulls last, mint`,
        count: sql`select count(*)::int as n from core.analytics_tokens ${where}`,
      };
    },
  },
  wallets: {
    columns: ['address', 'personId', 'label', 'kind', 'syncStatus', 'syncError', 'lastSyncedAt', 'syncedUntil', 'firstSeenAt', 'trades', 'transfers', 'addedAt'],
    query: (q) => {
      const where = q ? sql`where w.address = ${q} or w.address ilike ${like(q)} or p.label ilike ${like(q)}` : sql``;
      return {
        rows: sql`select w.address, w.person_id::int as "personId", ${personLabel} as label, p.kind, w.sync_status as "syncStatus", w.sync_error as "syncError",
          w.last_synced_at as "lastSyncedAt", w.synced_until as "syncedUntil", w.first_seen_at as "firstSeenAt",
          (select count(*)::int from core.analytics_trades t where t.wallet = w.address) as trades,
          (select count(*)::int from core.analytics_transfers t where t.wallet = w.address) as transfers, w.added_at as "addedAt"
          from core.analytics_wallets w join core.analytics_people p on p.id = w.person_id ${where}
          order by w.last_synced_at desc nulls last, w.address`,
        count: sql`select count(*)::int as n from core.analytics_wallets w join core.analytics_people p on p.id = w.person_id ${where}`,
      };
    },
  },
  people: {
    columns: ['personId', 'kind', 'userId', 'label', 'source', 'wallets', 'portfolioUsd', 'totalVolumeUsd', 'txCount', 'sizeBand', 'topCategory', 'lastSeen', 'createdAt'],
    query: (q) => {
      const where = q
        ? sql`where ${personLabel} ilike ${like(q)} or exists (select 1 from core.analytics_wallets x where x.person_id = p.id and x.address ilike ${like(q)})`
        : sql``;
      return {
        rows: sql`select p.id::int as "personId", p.kind, p.user_id::int as "userId", ${personLabel} as label, p.source,
          (select count(*)::int from core.analytics_wallets x where x.person_id = p.id) as wallets,
          m.portfolio_usd::float8 as "portfolioUsd", m.total_volume_usd::float8 as "totalVolumeUsd", m.tx_count as "txCount", m.size_band as "sizeBand",
          m.top_category as "topCategory", m.last_seen::text as "lastSeen", p.created_at as "createdAt"
          from core.analytics_people p left join core.analytics_person_metrics m on m.person_id = p.id ${where}
          order by m.portfolio_usd desc nulls last, p.id`,
        count: sql`select count(*)::int as n from core.analytics_people p ${where}`,
      };
    },
  },
  trades: {
    columns: ['at', 'wallet', 'personId', 'kind', 'fromSymbol', 'fromAmount', 'toSymbol', 'toAmount', 'volumeUsd', 'protocol', 'fromMint', 'toMint', 'txHash'],
    query: (q) => {
      const where = q ? sql`where t.wallet = ${q} or t.tx_hash = ${q} or t.from_mint = ${q} or t.to_mint = ${q} or f.symbol ilike ${q} or o.symbol ilike ${q}` : sql``;
      const from = sql`from core.analytics_trades t left join core.analytics_tokens f on f.mint = t.from_mint left join core.analytics_tokens o on o.mint = t.to_mint`;
      return {
        rows: sql`select t.at, t.wallet, t.person_id::int as "personId", t.kind, f.symbol as "fromSymbol", t.from_amount::text as "fromAmount",
          o.symbol as "toSymbol", t.to_amount::text as "toAmount", t.volume_usd::float8 as "volumeUsd", t.protocol, t.from_mint as "fromMint",
          t.to_mint as "toMint", t.tx_hash as "txHash" ${from} ${where} order by t.at desc, t.id`,
        count: sql`select count(*)::int as n ${from} ${where}`,
      };
    },
  },
  transfers: {
    columns: ['at', 'wallet', 'personId', 'direction', 'symbol', 'amount', 'valueUsd', 'counterparty', 'mint', 'txHash'],
    query: (q) => {
      const where = q ? sql`where t.wallet = ${q} or t.tx_hash = ${q} or t.mint = ${q} or t.counterparty = ${q} or k.symbol ilike ${q}` : sql``;
      const from = sql`from core.analytics_transfers t left join core.analytics_tokens k on k.mint = t.mint`;
      return {
        rows: sql`select t.at, t.wallet, t.person_id::int as "personId", t.direction, k.symbol, t.amount::text as amount, t.value_usd::float8 as "valueUsd",
          t.counterparty, t.mint, t.tx_hash as "txHash" ${from} ${where} order by t.at desc, t.id`,
        count: sql`select count(*)::int as n ${from} ${where}`,
      };
    },
  },
  holdings: {
    columns: ['day', 'wallet', 'personId', 'symbol', 'category', 'isSpam', 'amount', 'priceUsd', 'valueUsd', 'liquidityUsd', 'mint'],
    query: (q) => {
      const where = q ? sql`where h.wallet = ${q} or h.mint = ${q} or k.symbol ilike ${q}` : sql``;
      const from = sql`from (${latestHoldings(null)}) h left join core.analytics_tokens k on k.mint = h.mint`;
      return {
        rows: sql`select h.day::text as day, h.wallet, h.person_id::int as "personId", k.symbol, k.category, coalesce(k.is_spam, false) as "isSpam",
          h.amount::text as amount, h.price_usd::float8 as "priceUsd", h.value_usd::float8 as "valueUsd", h.liquidity_usd::float8 as "liquidityUsd", h.mint
          ${from} ${where} order by h.value_usd desc nulls last, h.wallet, h.mint`,
        count: sql`select count(*)::int as n ${from} ${where}`,
      };
    },
  },
};

/** What the console reads. Big reads run with a longer statement timeout than the app's (counts over a year of trades). */
@Injectable()
export class PgAnalyticsReader implements AnalyticsReader {
  constructor(@Inject(DB) private readonly db: Database) {}

  private read<T>(fn: (db: Database) => Promise<T>): Promise<T> {
    return this.db.transaction(async (tx) => {
      await tx.execute(sql.raw('set local statement_timeout = 20000'));
      return fn(tx as unknown as Database);
    });
  }

  private async rows<T = Row>(db: Database, query: SQL): Promise<T[]> {
    return (await db.execute(query)).rows as T[];
  }

  overview(now: Date): Promise<AnalyticsOverview> {
    return this.read(async (db) => {
      const [c] = await this.rows(db, sql`select
        (select count(*)::int from core.analytics_people) as people,
        (select count(*)::int from core.analytics_people where kind = 'app') as app_users,
        (select count(*)::int from core.analytics_people where kind = 'tracked') as tracked,
        (select count(*)::int from core.analytics_wallets) as wallets,
        (select count(*)::int from core.analytics_trades) as trades,
        (select count(*)::int from core.analytics_transfers) as transfers,
        (select count(*)::int from core.analytics_tokens) as tokens,
        (select count(*)::int from core.analytics_segments) as segments,
        (select max(last_synced_at) from core.analytics_wallets where sync_status = 'ok') as last_sync,
        (select max(day)::text from core.analytics_holdings) as last_snapshot,
        (select max(computed_at) from core.analytics_person_metrics) as metrics_at,
        (select round(avg((volume_usd is not null)::int)::numeric, 4)::float8 from core.analytics_trades) as priced,
        (select count(*)::int from core.analytics_tokens where category is not null and not is_spam) as categorised,
        (select count(*)::int from core.analytics_tokens where is_spam) as spam,
        (select count(*)::int from core.analytics_tokens where category_source = 'manual' or spam_source = 'manual') as manual`);
      const sync = await this.rows(db, sql`select sync_status as status, count(*)::int as n from core.analytics_wallets group by 1 order by 1`);
      const errors = await this.rows(db, sql`
        select address, left(coalesce(sync_error, ''), 300) as error, last_synced_at as at from core.analytics_wallets
        where sync_status = 'error' order by last_synced_at desc nulls last limit 50`);
      const since = new Date(now.getTime() - 119 * 86_400_000).toISOString().slice(0, 10);
      const daily = await this.rows(db, sql`
        select day::text as day, count(*)::int as trades, coalesce(sum(volume_usd), 0)::float8 as volume
        from core.analytics_trades where day >= ${since} group by day order by day`);
      const types = await this.rows(db, sql`
        select 'swap' as key, (select count(*)::int from core.analytics_trades) as n
        union all select 'transfer', (select count(*)::int from core.analytics_transfers)`);
      const protocols = await this.rows(db, sql`
        select protocol as key, count(*)::int as n, coalesce(sum(volume_usd), 0)::float8 as volume from core.analytics_trades
        where protocol <> '' group by protocol order by count(*) desc limit 10`);
      const categories = await this.rows(db, sql`
        select coalesce(k.category, ${UNCATEGORIZED}) as key, coalesce(sum(h.value_usd), 0)::float8 as value
        from (${latestHoldings(null)}) h left join core.analytics_tokens k on k.mint = h.mint
        where not coalesce(k.is_spam, false) and h.value_usd > 0 group by 1 order by 2 desc`);
      const bands = await this.rows(db, sql`select size_band as key, count(*)::int as n from core.analytics_person_metrics group by 1`);
      const coverage = await this.rows(db, sql`
        select case when usd_coverage_pct is null then 'no trades'
                    when usd_coverage_pct >= 0.9 then '≥90%' when usd_coverage_pct >= 0.7 then '70–90%'
                    when usd_coverage_pct >= 0.5 then '50–70%' else '<50%' end as bucket, count(*)::int as n
        from core.analytics_person_metrics group by 1 order by 1`);
      const r = c!;
      const bandOrder = ['shrimp', 'fish', 'dolphin', 'whale'];
      return {
        counts: {
          people: int(r['people']), appUsers: int(r['app_users']), trackedPeople: int(r['tracked']), wallets: int(r['wallets']), trades: int(r['trades']),
          transfers: int(r['transfers']), tokens: int(r['tokens']), segments: int(r['segments']), campaigns: 0,
        },
        freshness: {
          lastSync: iso(r['last_sync']), lastSnapshot: (r['last_snapshot'] as string | null) ?? null, metricsAt: iso(r['metrics_at']),
          pricedTradesPct: num(r['priced']), tokensCategorised: int(r['categorised']), tokensSpam: int(r['spam']), tokensManual: int(r['manual']),
        },
        syncStatus: sync.map((s) => ({ status: String(s['status']), wallets: int(s['n']) })),
        syncErrors: errors.map((e) => ({ address: String(e['address']), error: String(e['error']), at: iso(e['at']) })),
        charts: {
          dailyTrades: daily.map((d) => ({ day: String(d['day']), trades: int(d['trades']), volumeUsd: Number(d['volume']) })),
          txTypes: types.map((t) => ({ key: String(t['key']), count: int(t['n']) })),
          protocols: protocols.map((p) => ({ key: String(p['key']), count: int(p['n']), volumeUsd: Number(p['volume']) })),
          categories: categories.map((x) => ({ key: String(x['key']), valueUsd: Number(x['value']) })),
          sizeBands: bandOrder.map((key) => ({ key, people: int(bands.find((b) => b['key'] === key)?.['n']) })),
          coverage: coverage.map((x) => ({ bucket: String(x['bucket']), people: int(x['n']) })),
        },
      };
    });
  }

  dataPage(name: DataTable, page: number, q: string | null): Promise<DataPage> {
    const spec = TABLES[name];
    const { rows, count } = spec.query(q);
    return this.read(async (db) => {
      const list = await this.rows(db, sql`${rows} limit ${PAGE} offset ${(page - 1) * PAGE}`);
      const [total] = await this.rows<{ n: number }>(db, count);
      return {
        name,
        columns: spec.columns,
        rows: list.map((r) => cells(spec.columns, r)),
        total: total?.n ?? 0,
      };
    });
  }

  async patchToken(mint: string, patch: { category?: string | null; isSpam?: boolean }): Promise<boolean> {
    const sets: SQL[] = [];
    if (patch.category !== undefined) {
      sets.push(sql`category = ${patch.category}, category_source = 'manual'`);
      sets.push(sql`is_stable = coalesce(${patch.category} = 'stablecoin', false) or mint = any(${sql.param([...STABLE_MINTS])}::text[])`);
    }
    if (patch.isSpam !== undefined) sets.push(sql`is_spam = ${patch.isSpam}, spam_source = 'manual'`);
    if (!sets.length) {
      const [found] = await this.rows(this.db, sql`select 1 from core.analytics_tokens where mint = ${mint}`);
      return Boolean(found);
    }
    const result = await this.db.execute(sql`update core.analytics_tokens set ${sql.join(sets, sql`, `)}, updated_at = now() where mint = ${mint}`);
    return (result.rowCount ?? 0) > 0;
  }

  async tokenPage(mint: string): Promise<DataPage> {
    const spec = TABLES.tokens;
    return this.read(async (db) => {
      const list = await this.rows(db, sql`select * from (${spec.query(null).rows}) t where t.mint = ${mint}`);
      return {
        name: 'tokens', columns: spec.columns, total: list.length,
        rows: list.map((r) => cells(spec.columns, r)),
      };
    });
  }

  async person(id: number): Promise<Omit<PersonRow, 'values'> | null> {
    const [p] = await this.rows(this.db, sql`
      select p.id::int as id, p.kind, p.user_id::int as user_id, ${personLabel} as label, p.source,
             coalesce((select array_agg(w.address order by w.added_at, w.address) from core.analytics_wallets w where w.person_id = p.id), '{}') as wallets
      from core.analytics_people p where p.id = ${id}`);
    if (!p) return null;
    return {
      personId: int(p['id']), kind: p['kind'] as 'app' | 'tracked', userId: p['user_id'] === null ? null : int(p['user_id']), label: String(p['label']),
      source: String(p['source']), wallets: p['wallets'] as string[],
    };
  }

  async personDetail(id: number, now: Date): Promise<Omit<PersonDetail, 'scores'> | null> {
    const person = await this.person(id);
    if (!person) return null;
    return this.read(async (db) => {
      const [m] = await this.rows(db, sql`select * from core.analytics_person_metrics where person_id = ${id}`);
      const metrics: PersonDetail['metrics'] = { kind: person.kind, source: person.source };
      for (const [column, value] of Object.entries(m ?? {})) {
        if (column === 'person_id' || column === 'profile') continue;
        // catalog keys: drizzle names `volumeUsd365d` volume_usd365d, the catalog calls it volume_usd_365d
        const key = column.replace(/([a-z])(\d)/g, '$1_$2');
        if (value === null || value === undefined) metrics[key] = null;
        else if (key === 'computed_at') metrics[key] = iso(value);
        else if (key.endsWith('_seen')) metrics[key] = dayText(value);
        else if (TEXT_METRICS.has(key)) metrics[key] = String(value);
        else metrics[key] = Number(value);
      }
      const wallets = await this.rows(db, sql`
        select address, sync_status, sync_error, last_synced_at, first_seen_at from core.analytics_wallets where person_id = ${id} order by added_at, address`);
      const history = await this.rows(db, sql`
        select h.day::text as day, coalesce(sum(h.value_usd) filter (where not coalesce(k.is_spam, false)), 0)::float8 as value
        from core.analytics_holdings h left join core.analytics_tokens k on k.mint = h.mint
        where h.person_id = ${id} group by h.day order by h.day`);
      const holdings = await this.rows(db, sql`
        select h.mint, coalesce(k.symbol, '') as symbol, k.category, coalesce(k.is_spam, false) as is_spam, h.wallet, h.amount::text as amount,
               h.price_usd::float8 as price, h.value_usd::float8 as value, coalesce(k.liquidity_usd, h.liquidity_usd)::float8 as liquidity
        from (${latestHoldings(id)}) h left join core.analytics_tokens k on k.mint = h.mint
        order by h.value_usd desc nulls last, h.mint limit 200`);
      const traded = await this.rows(db, sql`
        select coalesce(k.category, ${UNCATEGORIZED}) as category, d.mint, sum(d.buy_count)::int as buys, sum(d.sell_count)::int as sells,
               sum(d.bought_usd)::float8 as bought, sum(d.sold_usd)::float8 as sold
        from core.analytics_token_days d left join core.analytics_tokens k on k.mint = d.mint
        where d.person_id = ${id} group by 1, 2`);
      const since = new Date(now.getTime() - 364 * 86_400_000).toISOString().slice(0, 10);
      const activity = await this.rows(db, sql`
        select tx_type, protocol, sum(tx_count)::int as n, sum(volume_usd)::float8 as usd,
               coalesce(sum(tx_count) filter (where day >= ${since}), 0)::int as n365, coalesce(sum(volume_usd) filter (where day >= ${since}), 0)::float8 as usd365
        from core.analytics_activity_days where person_id = ${id} group by tx_type, protocol`);
      const pnl = await this.rows(db, sql`
        select p.mint, coalesce(k.symbol, '') as symbol, p.realized_usd::float8 as realized, p.unrealized_usd::float8 as unrealized, p.buys, p.sells
        from core.analytics_token_pnl p left join core.analytics_tokens k on k.mint = p.mint
        where p.person_id = ${id} order by abs(coalesce(p.realized_usd, 0)) + abs(coalesce(p.unrealized_usd, 0)) desc, p.mint limit 100`);
      const counterparties = await this.rows(db, sql`
        select counterparty, count(*)::int as n, coalesce(sum(value_usd), 0)::float8 as value, max(at) as last_at
        from core.analytics_transfers where person_id = ${id} and counterparty is not null
        group by counterparty order by count(*) desc, counterparty limit 20`);

      // categories: what was bought and sold (all synced history) and what is held now
      const cats = new Map<string, { bought: Set<string>; held: Set<string>; boughtUsd: number; soldUsd: number; heldUsd: number; buys: number; sells: number }>();
      const cat = (key: string) => cats.get(key) ?? cats.set(key, { bought: new Set(), held: new Set(), boughtUsd: 0, soldUsd: 0, heldUsd: 0, buys: 0, sells: 0 }).get(key)!;
      for (const t of traded) {
        const c = cat(String(t['category']));
        if (int(t['buys']) > 0) c.bought.add(String(t['mint']));
        c.boughtUsd += Number(t['bought']);
        c.soldUsd += Number(t['sold']);
        c.buys += int(t['buys']);
        c.sells += int(t['sells']);
      }
      const allocation = new Map<string, number>();
      for (const h of holdings) {
        const value = num(h['value']);
        if (h['is_spam'] || value === null || value <= 0) continue;
        const key = (h['category'] as string | null) ?? UNCATEGORIZED;
        allocation.set(key, (allocation.get(key) ?? 0) + value);
        const c = cat(key);
        c.heldUsd += value;
        if (value >= 1) c.held.add(String(h['mint']));
      }
      const statRow = (key: string, rows: Row[]) => ({
        key, label: key || 'none',
        txCount: rows.reduce((s, r) => s + int(r['n']), 0), volumeUsd: rows.reduce((s, r) => s + Number(r['usd']), 0),
        txCount365d: rows.reduce((s, r) => s + int(r['n365']), 0), volumeUsd365d: rows.reduce((s, r) => s + Number(r['usd365']), 0),
      });
      const group = (rows: Row[], by: string) => {
        const groups = new Map<string, Row[]>();
        for (const r of rows) groups.set(String(r[by]), [...(groups.get(String(r[by])) ?? []), r]);
        return [...groups].map(([key, list]) => statRow(key, list));
      };
      const round2 = (n: number) => Math.round(n * 100) / 100;

      return {
        person,
        metrics,
        wallets: wallets.map((w) => ({
          address: String(w['address']), syncStatus: String(w['sync_status']), syncError: (w['sync_error'] as string | null) ?? null,
          lastSyncedAt: iso(w['last_synced_at']), firstSeenAt: iso(w['first_seen_at']),
        })),
        history: history.map((h) => ({ day: String(h['day']), valueUsd: round2(Number(h['value'])) })),
        allocation: [...allocation].sort((a, b) => b[1] - a[1]).map(([category, valueUsd]) => ({ category, valueUsd: round2(valueUsd) })),
        categories: [...cats].map(([category, c]) => ({
          category, distinctBought: c.bought.size, distinctHeld: c.held.size, boughtUsd: round2(c.boughtUsd), soldUsd: round2(c.soldUsd),
          netInvestedUsd: round2(c.boughtUsd - c.soldUsd), heldUsd: round2(c.heldUsd), buyCount: c.buys, sellCount: c.sells,
        })).sort((a, b) => b.boughtUsd + b.soldUsd + b.heldUsd - (a.boughtUsd + a.soldUsd + a.heldUsd)),
        txTypes: group(activity, 'tx_type').sort((a, b) => b.txCount - a.txCount),
        protocols: group(activity.filter((a) => a['tx_type'] === 'swap' && a['protocol'] !== ''), 'protocol').sort((a, b) => b.volumeUsd - a.volumeUsd),
        holdings: holdings.map((h) => ({
          mint: String(h['mint']), symbol: String(h['symbol']), category: (h['category'] as string | null) ?? null, isSpam: Boolean(h['is_spam']),
          wallet: String(h['wallet']), amount: String(h['amount']), priceUsd: num(h['price']), valueUsd: num(h['value']), liquidityUsd: num(h['liquidity']),
        })),
        pnl: pnl.map((p) => ({
          mint: String(p['mint']), symbol: String(p['symbol']), realizedUsd: num(p['realized']), unrealizedUsd: num(p['unrealized']), buys: int(p['buys']), sells: int(p['sells']),
        })),
        counterparties: counterparties.map((c) => ({
          address: String(c['counterparty']), transfers: int(c['n']), valueUsd: round2(Number(c['value'])), lastAt: iso(c['last_at'])!,
        })),
      };
    });
  }

  activity(id: number, page: number, type: 'swap' | 'transfer' | null): Promise<{ total: number; rows: ActivityRow[] }> {
    const swaps = sql`
      select 'swap' as type, t.at, t.wallet, t.tx_hash, t.volume_usd::float8 as value, t.protocol, t.from_mint, t.to_mint,
             t.from_amount::text as from_amount, t.to_amount::text as to_amount, f.symbol as from_symbol, o.symbol as to_symbol,
             null::text as direction, null::text as mint, null::text as amount, null::text as symbol, null::text as counterparty, t.id
      from core.analytics_trades t left join core.analytics_tokens f on f.mint = t.from_mint left join core.analytics_tokens o on o.mint = t.to_mint
      where t.person_id = ${id}`;
    const transfers = sql`
      select 'transfer', t.at, t.wallet, t.tx_hash, t.value_usd::float8, null, null, null, null, null, null, null,
             t.direction, t.mint, t.amount::text, k.symbol, t.counterparty, t.id
      from core.analytics_transfers t left join core.analytics_tokens k on k.mint = t.mint
      where t.person_id = ${id}`;
    const union = type === 'swap' ? swaps : type === 'transfer' ? transfers : sql`${swaps} union all ${transfers}`;
    return this.read(async (db) => {
      const list = await this.rows(db, sql`select * from (${union}) a order by at desc, id limit ${PAGE} offset ${(page - 1) * PAGE}`);
      const [total] = await this.rows<{ n: number }>(db, sql`
        select ${type === 'transfer' ? sql`0` : sql`(select count(*) from core.analytics_trades where person_id = ${id})`}::int
             + ${type === 'swap' ? sql`0` : sql`(select count(*) from core.analytics_transfers where person_id = ${id})`}::int as n`);
      return {
        total: total?.n ?? 0,
        rows: list.map((r) => ({
          type: r['type'] === 'swap' ? 'swap' : 'transfer', at: new Date(r['at'] as string), wallet: String(r['wallet']), txHash: String(r['tx_hash']),
          valueUsd: num(r['value']), protocol: (r['protocol'] as string | null) || null, fromMint: (r['from_mint'] as string | null) ?? null,
          toMint: (r['to_mint'] as string | null) ?? null, fromAmount: (r['from_amount'] as string | null) ?? null, toAmount: (r['to_amount'] as string | null) ?? null,
          fromSymbol: (r['from_symbol'] as string | null) ?? null, toSymbol: (r['to_symbol'] as string | null) ?? null,
          direction: (r['direction'] as string | null) ?? null, mint: (r['mint'] as string | null) ?? null, amount: (r['amount'] as string | null) ?? null,
          symbol: (r['symbol'] as string | null) ?? null, counterparty: (r['counterparty'] as string | null) ?? null,
        })),
      };
    });
  }
}
