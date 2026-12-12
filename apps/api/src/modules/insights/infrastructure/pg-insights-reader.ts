import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { DB, type Database } from '../../../shared/db/tokens.js';
import type { InsightsReader } from '../ports/insights-reader.js';
import { fromBaseUnits } from '@finscope/chain';
import { JURY_EMAIL } from '../../identity/index.js';

// rewards are USDC on Solana: 6 decimals
const toTokens = (units: string) => fromBaseUnits(units);

const rows = <T>(result: { rows: unknown[] }) => result.rows as T[];

/**
 * Read-only reporting for the admin panel. It reads across the product's tables on purpose (that is what a
 * dashboard is) and writes nothing, so it lives outside the modules that own them.
 */
@Injectable()
export class PgInsightsReader implements InsightsReader {
  constructor(@Inject(DB) private readonly db: Database) {}

  async platform() {
    const [totals] = rows<Record<string, number>>(await this.db.execute(sql`
      select
        (select count(*)::int from core.users where status = 'active') as users,
        (select count(*)::int from core.users where status = 'active' and onboarded_at is not null) as onboarded,
        (select count(*)::int from core.users where status = 'active' and created_at > now() - interval '7 days') as new_7d,
        (select count(distinct user_id)::int from core.wallet_proofs) as with_wallet,
        (select count(*)::int from core.wallet_proofs) as wallets,
        (select count(*)::int from core.participations) as participations,
        (select count(*)::int from core.participations where outcome = 'won') as wins,
        (select count(*)::int from core.participations where completed_at is not null) as finished
    `));
    const signups = rows<{ day: string; n: number }>(await this.db.execute(sql`
      select d::date::text as day, count(u.id)::int as n
      from generate_series(current_date - 29, current_date, '1 day') d
      left join core.users u on u.created_at::date = d::date and u.status = 'active'
      group by 1 order by 1
    `));
    const byStatus = rows<{ status: string; n: number }>(await this.db.execute(sql`
      select status, count(*)::int as n from core.campaigns group by 1`));
    const recent = rows<{ id: number; email: string | null; created_at: string; onboarded: boolean; wallets: number }>(
      await this.db.execute(sql`
        select u.id::int as id, (select email from core.user_identities i where i.user_id = u.id order by i.last_login_at desc limit 1) as email,
               u.created_at, u.onboarded_at is not null as onboarded,
               (select count(*)::int from core.wallet_proofs p where p.user_id = u.id) as wallets
        from core.users u where u.status = 'active' order by u.id desc limit 10`),
    );
    const earners = rows<{ address: string; total: string }>(await this.db.execute(sql`
      select max(address) as address, sum(amount_units)::text as total from core.entitlements
      where status = 'won' group by user_id order by sum(amount_units) desc limit 5`));
    const paid = rows<{ total: string }>(await this.db.execute(sql`
      select coalesce(sum(amount_units), 0)::text as total from core.entitlements where status = 'won'`));
    return {
      totals,
      funnel: [
        { step: 'Kayıt', count: totals!.users },
        { step: 'Cüzdan doğruladı', count: totals!.with_wallet },
        { step: 'Tanıtımı çözdü (aktif)', count: totals!.onboarded },
        { step: 'Bir kampanyaya katıldı', count: rows<{ n: number }>(await this.db.execute(sql`select count(distinct user_id)::int as n from core.participations where campaign_id in (select id from core.campaigns where not is_onboarding)`))[0]!.n },
        { step: 'Kazandı', count: rows<{ n: number }>(await this.db.execute(sql`select count(distinct user_id)::int as n from core.entitlements where status = 'won'`))[0]!.n },
      ],
      signups: signups.map((s) => ({ day: s.day, count: s.n })),
      campaigns: Object.fromEntries(byStatus.map((s) => [s.status, s.n])),
      recent: recent.map((r) => ({ id: r.id, email: r.email, createdAt: r.created_at, onboarded: r.onboarded, wallets: r.wallets })),
      topEarners: earners.map((e) => ({ address: e.address, earned: toTokens(e.total) })),
      totalOwed: toTokens(paid[0]!.total),
    };
  }

  async campaign(id: number) {
    const [c] = rows<{ id: number; status: string; is_onboarding: boolean; opens_at: string | null; closes_at: string | null; title: { tr: string } }>(
      await this.db.execute(sql`select id, status, is_onboarding, opens_at, closes_at, title from core.campaigns where id = ${id}`));
    if (!c) return null;
    const tiers = rows<{ id: number; name: string; max_winners: number; filled: number | null; eligible: number }>(await this.db.execute(sql`
      select t.id, t.name, t.max_winners, s.filled,
             (select count(*)::int from core.campaign_eligibility e where e.tier_id = t.id) as eligible
      from core.campaign_tiers t left join core.tier_slots s on s.tier_id = t.id
      where t.campaign_id = ${id} order by t.position`));
    const [funnel] = rows<Record<string, number>>(await this.db.execute(sql`
      select count(*)::int as joined,
             count(*) filter (where exists (select 1 from core.answers a where a.participation_id = p.id))::int as started,
             count(*) filter (where completed_at is not null)::int as finished,
             count(*) filter (where outcome = 'won')::int as won,
             count(*) filter (where outcome = 'full')::int as missed,
             count(*) filter (where outcome = 'disqualified')::int as disqualified,
             count(*) filter (where flags @> '["fast_answer"]'::jsonb)::int as flagged,
             coalesce(sum(wrong_answers), 0)::int as wrong_answers
      from core.participations p where campaign_id = ${id}`));
    const wrongs = rows<{ wrong: number; n: number }>(await this.db.execute(sql`
      select least(wrong_answers, 5) as wrong, count(*)::int as n from core.participations
      where campaign_id = ${id} and completed_at is not null group by 1 order by 1`));
    const finishes = rows<{ minute: number; n: number }>(await this.db.execute(sql`
      select floor(extract(epoch from (completed_at - ${c.opens_at ?? null}::timestamptz)) / 60)::int as minute, count(*)::int as n
      from core.participations where campaign_id = ${id} and completed_at is not null and ${c.opens_at ?? null}::timestamptz is not null
      group by 1 order by 1`));
    const [eligible] = rows<{ n: number }>(await this.db.execute(sql`
      select count(distinct address)::int as n from core.campaign_eligibility where campaign_id = ${id}`));
    const participants = rows<Record<string, unknown>>(await this.db.execute(sql`
      select p.user_id::int as user_id, (select email from core.user_identities i where i.user_id = p.user_id order by i.last_login_at desc limit 1) as email,
             t.name as tier, p.outcome, p.slot_no, p.wrong_answers, p.completed_at, p.flags,
             (select address from core.entitlements en where en.campaign_id = p.campaign_id and en.user_id = p.user_id) as address
      from core.participations p left join core.campaign_tiers t on t.id = p.tier_id
      where p.campaign_id = ${id}
      order by coalesce(p.outcome = 'won', false) desc, p.slot_no nulls last, p.completed_at nulls last limit 300`));
    return {
      campaign: { id: c.id, title: c.title, status: c.status, isOnboarding: c.is_onboarding, opensAt: c.opens_at, closesAt: c.closes_at },
      eligibleWallets: eligible!.n,
      tiers: tiers.map((t) => ({ name: t.name, maxWinners: t.max_winners, filled: t.filled ?? 0, eligible: t.eligible })),
      funnel: funnel!,
      wrongAnswers: wrongs.map((w) => ({ wrong: w.wrong, count: w.n })),
      finishTimeline: finishes.map((f) => ({ minute: f.minute, count: f.n })),
      participants: participants.map((p) => ({
        userId: p.user_id, email: p.email, tier: p.tier, outcome: p.outcome, slotNo: p.slot_no, wrong: p.wrong_answers,
        completedAt: p.completed_at, flags: p.flags, address: p.address,
      })),
    };
  }

  async users(query: string, page: number) {
    const size = 50;
    const like = `%${query.toLowerCase()}%`;
    const list = rows<Record<string, unknown>>(await this.db.execute(sql`
      select u.id::int as id, u.status, u.created_at, u.onboarded_at,
             (select string_agg(distinct i.email, ', ') from core.user_identities i where i.user_id = u.id) as email,
             (select string_agg(distinct i.provider, ', ') from core.user_identities i where i.user_id = u.id) as providers,
             (select count(*)::int from core.wallet_proofs p where p.user_id = u.id) as wallets,
             (select count(*)::int from core.participations p where p.user_id = u.id) as participations,
             (select count(*)::int from core.entitlements e where e.user_id = u.id and e.status = 'won') as wins
      from core.users u
      where u.status not in ('deleted', 'merged') and (${query} = '' or exists (
        select 1 from core.user_identities i where i.user_id = u.id and lower(i.email) like ${like}))
      order by u.id desc limit ${size} offset ${(page - 1) * size}`));
    const [total] = rows<{ n: number }>(await this.db.execute(sql`
      select count(*)::int as n from core.users u where u.status not in ('deleted', 'merged') and (${query} = '' or exists (
        select 1 from core.user_identities i where i.user_id = u.id and lower(i.email) like ${like}))`));
    return { total: total!.n, page, size, users: list };
  }

  /** Ban or restore an account; a banned person cannot sign in or play. */
  async setStatus(userId: number, status: 'active' | 'banned') {
    await this.db.execute(sql`update core.users set status = ${status} where id = ${userId} and status not in ('deleted', 'merged')`);
  }

  async walletOwners() {
    const result = rows<{ user_id: number; addresses: string[]; email: string | null; nickname: string | null }>(await this.db.execute(sql`
      select p.user_id::int as user_id, array_agg(w.address order by w.address) as addresses,
             -- the account's email (its sign-in email or the old-system one it took over): the analysis merges the
             -- old-import person with that email into it
             case when u.external_id like '%@%' then lower(u.external_id) end as email, u.nickname
      from core.wallet_proofs p join core.wallets w on w.id = p.wallet_id join core.users u on u.id = p.user_id
      where u.status = 'active' group by p.user_id, u.external_id, u.nickname order by p.user_id`));
    return result.map((r) => ({ userId: r.user_id, addresses: r.addresses, email: r.email, nickname: r.nickname }));
  }

  async appAccounts() {
    const result = rows<{ user_id: number; nickname: string | null; addresses: string[] }>(await this.db.execute(sql`
      select u.id::int as user_id, u.nickname,
             coalesce(array_agg(w.address order by w.address) filter (where w.address is not null), '{}') as addresses
      from core.users u
      left join core.wallet_proofs p on p.user_id = u.id
      left join core.wallets w on w.id = p.wallet_id
      where u.status = 'active'
        and not exists (select 1 from core.user_identities i where i.user_id = u.id and lower(i.email) = ${JURY_EMAIL})
      group by u.id, u.nickname order by u.id`));
    return result.map((r) => ({ userId: r.user_id, nickname: r.nickname, addresses: r.addresses }));
  }
}
