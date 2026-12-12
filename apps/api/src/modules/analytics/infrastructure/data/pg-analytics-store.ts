import { Inject, Injectable } from '@nestjs/common';
import { sql, type SQL } from 'drizzle-orm';
import { DB, type Database } from '../../../../shared/db/tokens.js';
import { isStableMint, primaryCategoryOf } from '../../domain/data/category-map.js';
import type { Candidate } from '../../domain/data/discovery.js';
import type { HoldingFact, PersonFacts, PnlFact, TokenFacts, TradeFact, TransferFact } from '../../domain/data/person-metrics.js';
import type {
  AnalyticsStore, PersonToMeasure, StoredHolding, StoredPnl, StoredTrade, StoredTransfer, SyncWallet, TokenRefresh, TokenStub,
} from '../../ports/data/analytics-store.js';
import type { AppAccount } from '../../ports/data/sources.js';
import {
  analyticsActivityDays, analyticsHoldings, analyticsPersonMetrics, analyticsTokenDays, analyticsTokenPnl, analyticsTokens, analyticsTrades,
  analyticsTransfers,
} from '../analytics.schema.js';

/** Postgres numeric text with at most `intDigits` integer digits (the column's room), or null when it does not fit. */
export function numeric(value: number | string | null | undefined, intDigits: number, scale = 18): string | null {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n) || Math.abs(n) >= 10 ** intDigits) return null;
  if (typeof value === 'string' && /^-?\d+(\.\d+)?$/.test(value.trim())) return value.trim();
  return n.toFixed(Math.min(scale, 18));
}
const amount = (v: string) => numeric(v, 20) ?? '0';
const usd6 = (v: number | null) => numeric(v, 18, 6);
const usd2 = (v: number | null) => numeric(v, 22, 2);

function chunks<T>(items: readonly T[], size = 1000): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

const PERSON_TABLES = [
  'analytics_trades', 'analytics_transfers', 'analytics_holdings', 'analytics_token_pnl', 'analytics_token_days', 'analytics_activity_days',
  'analytics_person_metrics',
] as const;
const WALLET_TABLES = ['analytics_trades', 'analytics_transfers', 'analytics_holdings', 'analytics_token_pnl'] as const;

type Row = Record<string, unknown>;
const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
const date = (v: unknown): Date | null => (v === null || v === undefined ? null : new Date(v as string));

/**
 * The analytics tables, written by the jobs. Big writes run in a transaction with a longer statement timeout than the
 * app's 2 s (a year of a wallet's trades, a rebuild of everyone's daily facts).
 */
@Injectable()
export class PgAnalyticsStore implements AnalyticsStore {
  constructor(@Inject(DB) private readonly db: Database) {}

  private work<T>(fn: (db: Database) => Promise<T>, timeoutMs = 120_000): Promise<T> {
    return this.db.transaction(async (tx) => {
      await tx.execute(sql.raw(`set local statement_timeout = ${timeoutMs}`));
      return fn(tx as unknown as Database);
    });
  }

  private async rows<T = Row>(db: Database, query: SQL): Promise<T[]> {
    return (await db.execute(query)).rows as T[];
  }

  private async dropPeople(db: Database, ids: number[]): Promise<void> {
    if (!ids.length) return;
    for (const table of PERSON_TABLES) await db.execute(sql`delete from core.${sql.raw(table)} where person_id = any(${sql.param(ids)}::bigint[])`);
  }

  private async dropWallets(db: Database, addresses: string[]): Promise<void> {
    if (!addresses.length) return;
    for (const table of WALLET_TABLES) await db.execute(sql`delete from core.${sql.raw(table)} where wallet = any(${sql.param(addresses)}::text[])`);
  }

  // ---------- people ----------

  mirrorAppPeople(accounts: AppAccount[]) {
    return this.work(async (db) => {
      const ids = accounts.map((a) => a.userId);
      const upserted = await this.rows<{ inserted: boolean }>(db, sql`
        insert into core.analytics_people (kind, user_id, label, source)
        select 'app', u, l, 'app' from unnest(${sql.param(ids)}::bigint[], ${sql.param(accounts.map((a) => a.nickname))}::text[]) as t(u, l)
        on conflict (user_id) do update set label = excluded.label, kind = 'app', source = 'app'
        returning (xmax = 0) as inserted`);
      const gone = await this.rows<{ id: number }>(db, sql`
        delete from core.analytics_people where kind = 'app' and not (user_id = any(${sql.param(ids)}::bigint[])) returning id`);
      await this.dropPeople(db, gone.map((g) => Number(g.id)));

      // who owns which wallet now, as the app says (a wallet is proven by one account at a time)
      const owner = new Map<string, number>();
      for (const a of accounts) for (const address of a.addresses) if (!owner.has(address)) owner.set(address, a.userId);
      const addresses = [...owner.keys()];
      const userIds = [...owner.values()];
      const links = sql`
        select l.a as address, p.id as person_id from unnest(${sql.param(addresses)}::text[], ${sql.param(userIds)}::bigint[]) as l(a, u)
        join core.analytics_people p on p.user_id = l.u`;

      // unlinked from an account: the wallet and its data go
      const unlinked = await this.rows<{ address: string }>(db, sql`
        delete from core.analytics_wallets w using core.analytics_people p
        where p.id = w.person_id and p.kind = 'app' and not (w.address = any(${sql.param(addresses)}::text[])) returning w.address`);
      await this.dropWallets(db, unlinked.map((u) => u.address));

      // a tracked wallet (or another account's) that an account now proves moves to that account, data and all
      const moved = await this.rows<{ address: string; person_id: number }>(db, sql`
        update core.analytics_wallets w set person_id = d.person_id from (${links}) d
        where w.address = d.address and w.person_id <> d.person_id returning w.address, d.person_id`);
      for (const table of WALLET_TABLES) {
        if (!moved.length) break;
        await db.execute(sql`
          update core.${sql.raw(table)} t set person_id = m.p
          from unnest(${sql.param(moved.map((m) => m.address))}::text[], ${sql.param(moved.map((m) => Number(m.person_id)))}::bigint[]) as m(a, p)
          where t.wallet = m.a`);
      }
      const orphans = await this.rows<{ id: number }>(db, sql`
        delete from core.analytics_people p where p.kind = 'tracked'
          and not exists (select 1 from core.analytics_wallets w where w.person_id = p.id) returning id`);
      await this.dropPeople(db, orphans.map((o) => Number(o.id)));

      const added = await db.execute(sql`
        insert into core.analytics_wallets (address, person_id) select address, person_id from (${links}) d on conflict (address) do nothing`);
      return {
        people: accounts.length,
        added: upserted.filter((u) => u.inserted).length,
        removed: gone.length,
        wallets: addresses.length,
        walletsAdded: added.rowCount ?? 0,
        walletsRemoved: unlinked.length,
        moved: moved.length,
      };
    });
  }

  async knownAddresses(addresses: string[]): Promise<Set<string>> {
    if (!addresses.length) return new Set();
    const rows = await this.rows<{ address: string }>(this.db, sql`
      select address from core.analytics_wallets where address = any(${sql.param(addresses)}::text[])`);
    return new Set(rows.map((r) => r.address));
  }

  addTracked(candidates: Candidate[]): Promise<number> {
    return this.work(async (db) => {
      let added = 0;
      for (const c of candidates) {
        const [wallet] = await this.rows<{ address: string }>(db, sql`select address from core.analytics_wallets where address = ${c.address}`);
        if (wallet) continue;
        const [person] = await this.rows<{ id: number }>(db, sql`
          insert into core.analytics_people (kind, label, source) values ('tracked', ${c.label}, ${c.source}) returning id`);
        await db.execute(sql`insert into core.analytics_wallets (address, person_id) values (${c.address}, ${Number(person!.id)})`);
        added += 1;
      }
      return added;
    });
  }

  async trackedPeopleCount(): Promise<number> {
    const [row] = await this.rows<{ n: number }>(this.db, sql`
      select count(distinct p.id)::int as n from core.analytics_people p join core.analytics_wallets w on w.person_id = p.id
      where p.kind = 'tracked' and w.sync_status <> 'skipped_bot'`);
    return row?.n ?? 0;
  }

  // ---------- wallets ----------

  async walletsToSync(): Promise<SyncWallet[]> {
    const rows = await this.rows(this.db, sql`
      select w.address, w.person_id, p.kind, w.synced_until, w.first_seen_at
      from core.analytics_wallets w join core.analytics_people p on p.id = w.person_id
      where w.sync_status <> 'skipped_bot' order by w.last_synced_at nulls first, w.added_at, w.address`);
    return rows.map((r) => ({
      address: String(r['address']), personId: Number(r['person_id']), kind: r['kind'] as SyncWallet['kind'],
      syncedUntil: date(r['synced_until']), firstSeenAt: date(r['first_seen_at']),
    }));
  }

  saveWalletSync(wallet: SyncWallet, data: {
    trades: StoredTrade[]; transfers: StoredTransfer[]; pnl: StoredPnl[] | null; tokens: TokenStub[]; syncedUntil: Date; firstSeenAt: Date | null; at: Date;
  }): Promise<void> {
    return this.work(async (db) => {
      const { address, personId } = wallet;
      const dayOf = (at: Date) => at.toISOString().slice(0, 10);
      for (const part of chunks(data.trades)) {
        await db.insert(analyticsTrades).values(part.map((t) => ({
          id: t.id, wallet: address, personId, at: t.at, day: dayOf(t.at), kind: t.kind, fromMint: t.fromMint, toMint: t.toMint,
          fromAmount: amount(t.fromAmount), toAmount: amount(t.toAmount), volumeUsd: usd6(t.volumeUsd), protocol: t.protocol, pool: t.pool, txHash: t.txHash,
        }))).onConflictDoNothing();
      }
      for (const part of chunks(data.transfers)) {
        await db.insert(analyticsTransfers).values(part.map((t) => ({
          id: t.id, wallet: address, personId, at: t.at, day: dayOf(t.at), direction: t.direction, mint: t.mint, amount: amount(t.amount),
          counterparty: t.counterparty, txHash: t.txHash,
        }))).onConflictDoNothing();
      }
      if (data.pnl) {
        await db.execute(sql`delete from core.analytics_token_pnl where wallet = ${address}`);
        const seen = new Set<string>();
        const rows = data.pnl.filter((p) => !seen.has(p.mint) && seen.add(p.mint));
        for (const part of chunks(rows)) {
          await db.insert(analyticsTokenPnl).values(part.map((p) => ({
            wallet: address, mint: p.mint, personId, realizedUsd: usd6(p.realizedUsd), unrealizedUsd: usd6(p.unrealizedUsd), buys: p.buys, sells: p.sells,
            boughtUsd: usd6(p.boughtUsd), soldUsd: usd6(p.soldUsd), updatedAt: data.at,
          })));
        }
      }
      await this.insertStubs(db, data.tokens);
      await db.execute(sql`
        update core.analytics_wallets set sync_status = 'ok', sync_error = null, last_synced_at = ${data.at}, synced_until = ${data.syncedUntil},
          first_seen_at = least(first_seen_at, ${data.firstSeenAt}::timestamptz)
        where address = ${address}`);
    });
  }

  async markWallet(address: string, status: 'error' | 'skipped_bot', error: string | null, at: Date): Promise<void> {
    await this.db.execute(sql`
      update core.analytics_wallets set sync_status = ${status}, sync_error = ${error?.slice(0, 500) ?? null}, last_synced_at = ${at}
      where address = ${address}`);
  }

  private async insertStubs(db: Database, tokens: TokenStub[]): Promise<void> {
    const seen = new Set<string>();
    const unique = tokens.filter((t) => t.mint && !seen.has(t.mint) && seen.add(t.mint));
    for (const part of chunks(unique)) {
      await db.insert(analyticsTokens).values(part.map((t) => ({
        mint: t.mint, symbol: t.symbol.slice(0, 40), name: t.name.slice(0, 200), decimals: t.decimals, coinId: t.coinId ?? null,
        priceUsd: numeric(t.priceUsd, 20), liquidityUsd: usd2(t.liquidityUsd ?? null), isSpam: t.isSpam ?? false,
        // SOL and the big stablecoins need no lookup to be known
        category: primaryCategoryOf(t.mint, []), isStable: isStableMint(t.mint),
      }))).onConflictDoNothing();
    }
  }

  // ---------- tokens ----------

  mintsSeen(): Promise<string[]> {
    return this.work(async (db) => (await this.rows<{ mint: string }>(db, sql`
      select mint from core.analytics_tokens
      union select from_mint from core.analytics_trades union select to_mint from core.analytics_trades
      union select mint from core.analytics_transfers union select mint from core.analytics_holdings
      union select mint from core.analytics_token_pnl`)).map((r) => r.mint).filter((m) => m !== ''));
  }

  refreshTokens(rows: TokenRefresh[], at: Date): Promise<void> {
    const t = analyticsTokens;
    return this.work(async (db) => {
      for (const part of chunks(rows)) {
        await db.insert(t).values(part.map((r) => ({
          mint: r.mint, symbol: r.symbol.slice(0, 40), name: r.name.slice(0, 200), coinId: r.coinId, decimals: r.decimals,
          priceUsd: numeric(r.priceUsd, 20), liquidityUsd: usd2(r.liquidityUsd), marketCapUsd: usd2(r.marketCapUsd), isSpam: r.isSpam, isStable: r.isStable,
          updatedAt: at,
        }))).onConflictDoUpdate({
          target: t.mint,
          set: {
            symbol: sql`case when excluded.symbol <> '' then excluded.symbol else ${t.symbol} end`,
            name: sql`case when excluded.name <> '' then excluded.name else ${t.name} end`,
            coinId: sql`coalesce(excluded.coin_id, ${t.coinId})`,
            decimals: sql`coalesce(excluded.decimals, ${t.decimals})`,
            priceUsd: sql`excluded.price_usd`,
            liquidityUsd: sql`excluded.liquidity_usd`,
            marketCapUsd: sql`excluded.market_cap_usd`,
            isSpam: sql`case when ${t.spamSource} = 'manual' then ${t.isSpam} else excluded.is_spam end`,
            isStable: sql`excluded.is_stable or coalesce(${t.category} = 'stablecoin', false)`,
            updatedAt: sql`excluded.updated_at`,
          },
        });
      }
    });
  }

  async tokensNeedingCategories(limit: number): Promise<{ mint: string; coinId: string | null }[]> {
    const rows = await this.rows<{ mint: string; coin_id: string | null }>(this.db, sql`
      select mint, coin_id from core.analytics_tokens
      where not is_spam and category_source = 'coingecko' and category is null
      order by liquidity_usd desc nulls last, mint limit ${limit}`);
    return rows.map((r) => ({ mint: r.mint, coinId: r.coin_id }));
  }

  async setCoinGeckoCategories(rows: { mint: string; categories: string[]; category: string | null; gtScore: number | null }[]): Promise<void> {
    if (!rows.length) return;
    await this.work(async (db) => {
      for (const part of chunks(rows)) {
        await db.execute(sql`
          update core.analytics_tokens t set
            categories = r.names::jsonb,
            gt_score = coalesce(r.gt::numeric, t.gt_score),
            category = case when t.category_source = 'coingecko' then r.cat else t.category end,
            is_stable = t.is_stable or coalesce(t.category_source = 'coingecko' and r.cat = 'stablecoin', false)
          from unnest(${sql.param(part.map((p) => p.mint))}::text[], ${sql.param(part.map((p) => JSON.stringify(p.categories)))}::text[],
                      ${sql.param(part.map((p) => p.category))}::text[], ${sql.param(part.map((p) => numeric(p.gtScore, 4, 2)))}::text[]) as r(mint, names, cat, gt)
          where t.mint = r.mint`);
      }
    });
  }

  async tokensForAi(limit: number): Promise<{ mint: string; symbol: string; name: string; coinId: string | null }[]> {
    const rows = await this.rows<{ mint: string; symbol: string; name: string; coin_id: string | null }>(this.db, sql`
      select mint, symbol, name, coin_id from core.analytics_tokens
      where category is null and not is_spam and category_source = 'coingecko'
      order by liquidity_usd desc nulls last, mint limit ${limit}`);
    return rows.map((r) => ({ mint: r.mint, symbol: r.symbol, name: r.name, coinId: r.coin_id }));
  }

  async setAiCategories(rows: { mint: string; category: string | null }[]): Promise<void> {
    if (!rows.length) return;
    await this.db.execute(sql`
      update core.analytics_tokens t set category = r.cat, category_source = 'ai', is_stable = t.is_stable or coalesce(r.cat = 'stablecoin', false)
      from unnest(${sql.param(rows.map((r) => r.mint))}::text[], ${sql.param(rows.map((r) => r.category))}::text[]) as r(mint, cat)
      where t.mint = r.mint and t.category_source = 'coingecko'`);
  }

  valueTransfers(): Promise<number> {
    return this.work(async (db) => (await db.execute(sql`
      update core.analytics_transfers t set value_usd = round(t.amount * k.price_usd, 6)
      from core.analytics_tokens k
      where k.mint = t.mint and t.value_usd is null and not k.is_spam and k.price_usd is not null and t.amount * k.price_usd < 1e15`)).rowCount ?? 0);
  }

  // ---------- holdings ----------

  async walletsToSnapshot(): Promise<{ address: string; personId: number }[]> {
    const rows = await this.rows<{ address: string; person_id: number }>(this.db, sql`
      select address, person_id from core.analytics_wallets where sync_status <> 'skipped_bot' order by address`);
    return rows.map((r) => ({ address: r.address, personId: Number(r.person_id) }));
  }

  saveHoldings(day: string, wallet: { address: string; personId: number }, rows: StoredHolding[], tokens: TokenStub[]): Promise<void> {
    return this.work(async (db) => {
      await db.execute(sql`delete from core.analytics_holdings where day = ${day} and wallet = ${wallet.address}`);
      const seen = new Set<string>();
      const unique = rows.filter((r) => !seen.has(r.mint) && seen.add(r.mint));
      for (const part of chunks(unique)) {
        await db.insert(analyticsHoldings).values(part.map((h) => ({
          day, wallet: wallet.address, personId: wallet.personId, mint: h.mint, amount: amount(h.amount), priceUsd: numeric(h.priceUsd, 20),
          valueUsd: usd6(h.valueUsd), liquidityUsd: usd2(h.liquidityUsd),
        })));
      }
      await this.insertStubs(db, tokens);
    });
  }

  // ---------- metrics ----------

  async peopleToMeasure(): Promise<PersonToMeasure[]> {
    const rows = await this.rows(this.db, sql`
      select p.id, p.kind, count(w.address)::int as wallets, count(w.address) filter (where w.sync_status <> 'skipped_bot')::int as live,
             min(w.first_seen_at) as first_seen
      from core.analytics_people p left join core.analytics_wallets w on w.person_id = p.id
      group by p.id, p.kind order by p.id`);
    return rows.map((r) => ({
      personId: Number(r['id']), kind: r['kind'] as PersonToMeasure['kind'], walletCount: Number(r['wallets']), liveWallets: Number(r['live']),
      firstSeenAt: date(r['first_seen']),
    }));
  }

  async tokenFacts(): Promise<Map<string, TokenFacts>> {
    const rows = await this.work((db) => this.rows<{ mint: string; category: string | null; is_spam: boolean; is_stable: boolean; liquidity_usd: string | null }>(db, sql`
      select mint, category, is_spam, is_stable, liquidity_usd from core.analytics_tokens`));
    return new Map(rows.map((r) => [r.mint, { category: r.category, isSpam: r.is_spam, isStable: r.is_stable, liquidityUsd: num(r.liquidity_usd) }]));
  }

  personInputs(personId: number) {
    return this.work(async (db) => {
      const trades = await this.rows(db, sql`
        select at, from_mint, to_mint, volume_usd, protocol, tx_hash from core.analytics_trades where person_id = ${personId}`);
      const transfers = await this.rows(db, sql`
        select at, direction, mint, value_usd, tx_hash from core.analytics_transfers where person_id = ${personId}`);
      // each wallet's latest close
      const holdings = await this.rows(db, sql`
        select h.mint, h.value_usd, h.liquidity_usd from core.analytics_holdings h
        join (select wallet, max(day) as day from core.analytics_holdings where person_id = ${personId} group by wallet) l
          on l.wallet = h.wallet and l.day = h.day
        where h.person_id = ${personId}`);
      const pnl = await this.rows(db, sql`
        select mint, realized_usd, unrealized_usd, buys, sells from core.analytics_token_pnl where person_id = ${personId}`);
      return {
        trades: trades.map((t): TradeFact => ({
          at: new Date(t['at'] as string), fromMint: String(t['from_mint']), toMint: String(t['to_mint']), volumeUsd: num(t['volume_usd']),
          protocol: String(t['protocol'] ?? ''), txHash: String(t['tx_hash']),
        })),
        transfers: transfers.map((t): TransferFact => ({
          at: new Date(t['at'] as string), direction: t['direction'] === 'out' ? 'out' : 'in', mint: String(t['mint']), valueUsd: num(t['value_usd']),
          txHash: String(t['tx_hash']),
        })),
        holdings: holdings.map((h): HoldingFact => ({ mint: String(h['mint']), valueUsd: num(h['value_usd']), liquidityUsd: num(h['liquidity_usd']) })),
        pnl: pnl.map((p): PnlFact => ({
          mint: String(p['mint']), realizedUsd: num(p['realized_usd']), unrealizedUsd: num(p['unrealized_usd']), buys: Number(p['buys']), sells: Number(p['sells']),
        })),
      };
    });
  }

  writePersonFacts(personId: number, facts: PersonFacts, at: Date): Promise<void> {
    return this.work(async (db) => {
      await db.execute(sql`delete from core.analytics_token_days where person_id = ${personId}`);
      await db.execute(sql`delete from core.analytics_activity_days where person_id = ${personId}`);
      for (const part of chunks(facts.tokenDays)) {
        await db.insert(analyticsTokenDays).values(part.map((d) => ({
          personId, day: d.day, mint: d.mint, buyCount: d.buyCount, sellCount: d.sellCount, boughtUsd: usd6(d.boughtUsd) ?? '0', soldUsd: usd6(d.soldUsd) ?? '0',
          transferInCount: d.transferInCount, transferOutCount: d.transferOutCount, inflowUsd: usd6(d.inflowUsd) ?? '0', outflowUsd: usd6(d.outflowUsd) ?? '0',
        })));
      }
      for (const part of chunks(facts.activityDays)) {
        await db.insert(analyticsActivityDays).values(part.map((d) => ({
          personId, day: d.day, txType: d.txType, protocol: d.protocol, txCount: d.txCount, pricedCount: d.pricedCount, volumeUsd: usd6(d.volumeUsd) ?? '0',
        })));
      }
      const m = facts.metrics;
      const money = (v: number) => usd2(v) ?? '0';
      const ratio = (v: number | null) => (v === null ? null : v.toFixed(4));
      const row = {
        computedAt: at,
        portfolioUsd: money(m.portfolioUsd), buyingPowerUsd: money(m.buyingPowerUsd), dryPowderUsd: money(m.dryPowderUsd), sizeBand: m.sizeBand,
        holdingsStablecoinUsd: money(m.holdingsStablecoinUsd), holdingsStakingUsd: money(m.holdingsStakingUsd),
        holdingsLongtailUsd: money(m.holdingsLongtailUsd), holdingsIdleUsd: money(m.holdingsIdleUsd), distinctTokensHeld: m.distinctTokensHeld,
        totalVolumeUsd: money(m.totalVolumeUsd), volumeUsd365d: money(m.volumeUsd365d), txCount: m.txCount, activeMonths: m.activeMonths,
        walletAgeDays: m.walletAgeDays, inactiveDays: m.inactiveDays, firstSeen: m.firstSeen, lastSeen: m.lastSeen, maxTradesPerDay: m.maxTradesPerDay,
        realizedPnlUsd: money(m.realizedPnlUsd), unrealizedPnlUsd: money(m.unrealizedPnlUsd), netPnlUsd: money(m.netPnlUsd), tokensTraded: m.tokensTraded,
        winRatePct: ratio(m.winRatePct), walletCount: m.walletCount, topCategory: m.topCategory, topProtocol: m.topProtocol,
        usdCoveragePct: ratio(m.usdCoveragePct),
        scoreHolder: ratio(m.scoreHolder)!, scoreTrader: ratio(m.scoreTrader)!, scoreRecency: ratio(m.scoreRecency)!, scoreDefiNative: ratio(m.scoreDefiNative)!,
        scoreDegen: ratio(m.scoreDegen)!, scoreAirdropFarmer: ratio(m.scoreAirdropFarmer)!, scoreLowValueActivity: ratio(m.scoreLowValueActivity)!,
        scoreBot: ratio(m.scoreBot)!,
        profile: facts.profile as unknown as Record<string, unknown>,
      };
      await db.insert(analyticsPersonMetrics).values({ personId, ...row }).onConflictDoUpdate({ target: analyticsPersonMetrics.personId, set: row });
    });
  }

  dropUnmeasured(keep: number[]): Promise<number> {
    return this.work(async (db) => {
      let dropped = 0;
      for (const table of ['analytics_person_metrics', 'analytics_token_days', 'analytics_activity_days']) {
        dropped += (await db.execute(sql`delete from core.${sql.raw(table)} where not (person_id = any(${sql.param(keep)}::bigint[]))`)).rowCount ?? 0;
      }
      return dropped;
    });
  }
}
