import { Injectable } from '@nestjs/common';
import type { CampaignInput, EligibilityEntry } from '@finscope/contracts';
import { and, asc, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import { DbContext } from '../../../shared/db/transaction-context.js';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import type { Campaign, Tier } from '../domain/campaign.js';
import type { CampaignRepository, TierSlotView } from '../ports/campaign-repository.js';
import {
  campaignContent,
  campaignEligibility,
  campaignEligibleAccounts,
  campaignQuestions,
  campaignTiers,
  campaigns,
  tierSlots,
} from './campaigns.schema.js';

type CampaignRow = typeof campaigns.$inferSelect;

/** Solana addresses are case-sensitive: kept exactly as given. */
const walletKey = (address: string): string => address.trim();
const trimDecimal = (v: string): string => (v.includes('.') ? v.replace(/0+$/, '').replace(/\.$/, '') : v);

const toCampaign = (
  row: CampaignRow, tiers: Tier[], questions: Campaign['questions'], content: Campaign['content'] = [],
): Campaign => ({
  id: row.id,
  title: row.title,
  blurb: row.blurb,
  sponsor: row.sponsor,
  isOnboarding: row.isOnboarding,
  status: row.status as Campaign['status'],
  opensAt: row.opensAt,
  closesAt: row.closesAt,
  claimDeadline: row.claimDeadline,
  publishedAt: row.publishedAt,
  penaltySeconds: row.penaltySeconds,
  coverUrl: row.coverUrl,
  videoUrl: row.videoUrl,
  tokenAddress: row.tokenAddress,
  eligibility: row.eligibility === 'holding' || row.eligibility === 'segment' ? row.eligibility : 'list',
  audience: row.audience === 'eligible' ? 'eligible' : 'all',
  tiers,
  questions,
  content,
});

const toTier = (row: typeof campaignTiers.$inferSelect): Tier => ({
  id: row.id,
  position: row.position,
  name: row.name,
  rewardPerUser: row.rewardPerUser,
  maxWinners: row.maxWinners,
  minHoldingUsd: row.minHoldingUsd === null ? null : trimDecimal(row.minHoldingUsd),
  rule: row.rule ?? null,
});

@Injectable()
export class DrizzleCampaignRepository implements CampaignRepository {
  constructor(private readonly context: DbContext) {}

  private get db() {
    return this.context.current();
  }

  async saveDraft(id: number, input: CampaignInput): Promise<number> {
    const values = {
      title: input.title,
      blurb: input.blurb ?? null,
      sponsor: input.sponsor ?? null,
      isOnboarding: input.isOnboarding,
      opensAt: input.opensAt ? new Date(input.opensAt) : null,
      closesAt: input.closesAt ? new Date(input.closesAt) : null,
      claimDeadline: input.claimDeadline ? new Date(input.claimDeadline) : null,
      penaltySeconds: input.penaltySeconds,
      coverUrl: input.coverUrl ?? null,
      videoUrl: input.videoUrl ?? null,
      tokenAddress: input.tokenAddress?.trim() ?? null,
      eligibility: input.eligibility,
      audience: input.audience,
    };
    let campaignId = id;
    if (id === 0) {
      const [row] = await this.db.insert(campaigns).values(values).returning({ id: campaigns.id });
      campaignId = row!.id;
    } else {
      const [current] = await this.db.select().from(campaigns).where(eq(campaigns.id, id)).for('update');
      if (!current) throw new DomainError('not_found', 'campaign_not_found');
      if (current.status !== 'draft') throw new DomainError('conflict', 'campaign_locked');
      await this.db.update(campaigns).set(values).where(eq(campaigns.id, id));
      // replacing the tiers also drops the frozen list that pointed at them
      await this.db.delete(campaignTiers).where(eq(campaignTiers.campaignId, id));
      await this.db.delete(campaignQuestions).where(eq(campaignQuestions.campaignId, id));
      await this.db.delete(campaignContent).where(eq(campaignContent.campaignId, id));
    }
    if (input.content.length) {
      await this.db.insert(campaignContent).values(input.content.map((c, position) => ({
        campaignId, position, title: c.title, body: c.body, imageUrl: c.imageUrl ?? null, videoUrl: c.videoUrl ?? null,
      })));
    }
    if (input.tiers.length) {
      await this.db.insert(campaignTiers).values(
        input.tiers.map((t, position) => ({
          campaignId, position, name: t.name, rewardPerUser: t.rewardPerUser, maxWinners: t.maxWinners, minHoldingUsd: t.minHoldingUsd ?? null,
          rule: (t.rule as Record<string, unknown> | null | undefined) ?? null,
        })),
      );
    }
    if (input.questions.length) {
      await this.db.insert(campaignQuestions).values(
        input.questions.map((q, position) => ({ campaignId, position, prompt: q.prompt, options: q.options, correctIndex: q.correctIndex })),
      );
    }
    return campaignId;
  }

  async findById(id: number): Promise<Campaign | null> {
    const [row] = await this.db.select().from(campaigns).where(eq(campaigns.id, id));
    if (!row) return null;
    const tiers = await this.db.select().from(campaignTiers).where(eq(campaignTiers.campaignId, id)).orderBy(asc(campaignTiers.position));
    const questions = await this.db.select().from(campaignQuestions).where(eq(campaignQuestions.campaignId, id)).orderBy(asc(campaignQuestions.position));
    const content = await this.db.select().from(campaignContent).where(eq(campaignContent.campaignId, id)).orderBy(asc(campaignContent.position));
    return toCampaign(row, tiers.map(toTier), questions.map((q) => ({
      id: q.id, position: q.position, prompt: q.prompt, options: q.options, correctIndex: q.correctIndex,
    })), content.map((c) => ({
      title: c.title, body: c.body, ...(c.imageUrl ? { imageUrl: c.imageUrl } : {}), ...(c.videoUrl ? { videoUrl: c.videoUrl } : {}),
    })));
  }

  async list() {
    const rows = await this.db.select().from(campaigns).orderBy(sql`${campaigns.id} desc`);
    return rows.map((r) => ({
      id: r.id, title: r.title, status: r.status as Campaign['status'], isOnboarding: r.isOnboarding, opensAt: r.opensAt,
    }));
  }

  async listLive(): Promise<Omit<Campaign, 'questions'>[]> {
    const rows = await this.db.select().from(campaigns).where(inArray(campaigns.status, ['published', 'closed']));
    if (rows.length === 0) return [];
    const tiers = await this.db.select().from(campaignTiers)
      .where(inArray(campaignTiers.campaignId, rows.map((r) => r.id))).orderBy(asc(campaignTiers.position));
    return rows.map((row) => {
      const campaign = toCampaign(row, tiers.filter((t) => t.campaignId === row.id).map(toTier), []);
      return { ...campaign, questions: undefined } as unknown as Omit<Campaign, 'questions'>;
    });
  }

  async replaceEligibility(campaignId: number, entries: EligibilityEntry[]): Promise<void> {
    const [current] = await this.db.select().from(campaigns).where(eq(campaigns.id, campaignId)).for('update');
    if (!current) throw new DomainError('not_found', 'campaign_not_found');
    if (current.status !== 'draft') throw new DomainError('conflict', 'campaign_locked');
    const tiers = await this.db.select().from(campaignTiers).where(eq(campaignTiers.campaignId, campaignId));
    const byPosition = new Map(tiers.map((t) => [t.position, t.id]));
    // a wallet or account listed twice keeps the better (lower) tier, the same first-match rule the segments use
    const bestWallet = new Map<string, number>();
    const bestAccount = new Map<number, number>();
    for (const entry of entries) {
      const { tierPosition } = entry;
      if (!byPosition.has(tierPosition)) throw new DomainError('invalid', 'unknown_tier_position', { tierPosition });
      if ('userId' in entry) bestAccount.set(entry.userId, Math.min(bestAccount.get(entry.userId) ?? tierPosition, tierPosition));
      else {
        const key = walletKey(entry.address);
        bestWallet.set(key, Math.min(bestWallet.get(key) ?? tierPosition, tierPosition));
      }
    }
    await this.db.delete(campaignEligibility).where(eq(campaignEligibility.campaignId, campaignId));
    await this.db.delete(campaignEligibleAccounts).where(eq(campaignEligibleAccounts.campaignId, campaignId));
    const wallets = [...bestWallet].map(([address, position]) => ({ campaignId, address, tierId: byPosition.get(position)! }));
    for (let i = 0; i < wallets.length; i += 5000) {
      await this.db.insert(campaignEligibility).values(wallets.slice(i, i + 5000));
    }
    const accounts = [...bestAccount].map(([userId, position]) => ({ campaignId, userId, tierId: byPosition.get(position)!, address: null }));
    for (let i = 0; i < accounts.length; i += 5000) {
      await this.db.insert(campaignEligibleAccounts).values(accounts.slice(i, i + 5000));
    }
  }

  async countEligibility(campaignId: number): Promise<number> {
    const [wallets] = await this.db.select({ n: sql<number>`count(*)::int` }).from(campaignEligibility).where(eq(campaignEligibility.campaignId, campaignId));
    const [accounts] = await this.db.select({ n: sql<number>`count(*)::int` }).from(campaignEligibleAccounts)
      .where(and(eq(campaignEligibleAccounts.campaignId, campaignId), isNull(campaignEligibleAccounts.address)));
    return (wallets?.n ?? 0) + (accounts?.n ?? 0);
  }

  async namedAccounts(campaignId: number): Promise<number[]> {
    const rows = await this.db.select({ userId: campaignEligibleAccounts.userId }).from(campaignEligibleAccounts)
      .where(and(eq(campaignEligibleAccounts.campaignId, campaignId), isNull(campaignEligibleAccounts.address)));
    return rows.map((r) => r.userId);
  }

  async eligibleAddresses(campaignId: number): Promise<string[]> {
    const rows = await this.db.select({ address: campaignEligibility.address }).from(campaignEligibility)
      .where(eq(campaignEligibility.campaignId, campaignId));
    return rows.map((r) => r.address);
  }

  async eligibleAccounts(campaignId: number): Promise<number[]> {
    const rows = await this.db.select({ userId: campaignEligibleAccounts.userId }).from(campaignEligibleAccounts)
      .where(eq(campaignEligibleAccounts.campaignId, campaignId));
    return rows.map((r) => r.userId);
  }

  async countEligibleAccounts(campaignId: number): Promise<number> {
    const [row] = await this.db.select({ n: sql<number>`count(*)::int` }).from(campaignEligibleAccounts)
      .where(eq(campaignEligibleAccounts.campaignId, campaignId));
    return row?.n ?? 0;
  }

  async findEligibleTier(campaignId: number, userId: number): Promise<Tier | null> {
    const [row] = await this.db
      .select({ tier: campaignTiers })
      .from(campaignEligibleAccounts)
      .innerJoin(campaignTiers, eq(campaignTiers.id, campaignEligibleAccounts.tierId))
      .where(and(eq(campaignEligibleAccounts.campaignId, campaignId), eq(campaignEligibleAccounts.userId, userId)));
    return row ? toTier(row.tier) : null;
  }

  async publish(campaignId: number, at: Date, owners: Map<string, number>): Promise<number[]> {
    const [row] = await this.db.select().from(campaigns).where(eq(campaigns.id, campaignId)).for('update');
    if (!row) throw new DomainError('not_found', 'campaign_not_found');
    if (row.status !== 'draft') throw new DomainError('conflict', 'campaign_locked');
    // one live intro at a time: publishing a new one closes the old (people who solved it stay onboarded)
    const replaced = row.isOnboarding
      ? (await this.db.update(campaigns).set({ status: 'closed' })
          .where(and(eq(campaigns.isOnboarding, true), eq(campaigns.status, 'published'), ne(campaigns.id, campaignId)))
          .returning({ id: campaigns.id })).map((r) => r.id)
      : [];
    await this.freezeAccounts(campaignId, owners);
    await this.db.update(campaigns).set({ status: 'published', publishedAt: at }).where(eq(campaigns.id, campaignId));
    const tiers = await this.db.select().from(campaignTiers).where(eq(campaignTiers.campaignId, campaignId));
    if (tiers.length) {
      await this.db.insert(tierSlots).values(tiers.map((t) => ({ tierId: t.id, campaignId, maxWinners: t.maxWinners, filled: 0 })));
    }
    return replaced;
  }

  /**
   * Each owned wallet on the list puts its owner in, unless the panel named that account already (its tier stands);
   * an account owning several listed wallets keeps the best tier.
   */
  private async freezeAccounts(campaignId: number, owners: Map<string, number>): Promise<void> {
    const listed = await this.db
      .select({ address: campaignEligibility.address, tierId: campaignEligibility.tierId, position: campaignTiers.position })
      .from(campaignEligibility)
      .innerJoin(campaignTiers, eq(campaignTiers.id, campaignEligibility.tierId))
      .where(eq(campaignEligibility.campaignId, campaignId))
      .orderBy(asc(campaignTiers.position), asc(campaignEligibility.address));
    const named = new Set(await this.namedAccounts(campaignId));
    const byUser = new Map<number, { campaignId: number; userId: number; tierId: number; address: string }>();
    for (const { address, tierId } of listed) {
      const userId = owners.get(address);
      if (userId !== undefined && !named.has(userId) && !byUser.has(userId)) byUser.set(userId, { campaignId, userId, tierId, address });
    }
    const rows = [...byUser.values()];
    for (let i = 0; i < rows.length; i += 5000) {
      await this.db.insert(campaignEligibleAccounts).values(rows.slice(i, i + 5000));
    }
  }

  async moveAccount(fromUserId: number, intoUserId: number): Promise<void> {
    // where both accounts were let into the same campaign, the keeper keeps its own place and the other is dropped
    await this.db.execute(sql`delete from core.campaign_eligible_accounts a using core.campaign_eligible_accounts b
      where a.user_id = ${fromUserId} and b.user_id = ${intoUserId} and b.campaign_id = a.campaign_id`);
    await this.db.update(campaignEligibleAccounts).set({ userId: intoUserId }).where(eq(campaignEligibleAccounts.userId, fromUserId));
  }

  async close(campaignId: number): Promise<void> {
    const done = await this.db.update(campaigns).set({ status: 'closed' })
      .where(and(eq(campaigns.id, campaignId), eq(campaigns.status, 'published'))).returning({ id: campaigns.id });
    if (done.length === 0) throw new DomainError('conflict', 'campaign_not_published');
  }

  async slots(campaignId: number): Promise<TierSlotView[]> {
    return this.db
      .select({ tierId: tierSlots.tierId, name: campaignTiers.name, maxWinners: tierSlots.maxWinners, filled: tierSlots.filled })
      .from(tierSlots)
      .innerJoin(campaignTiers, eq(campaignTiers.id, tierSlots.tierId))
      .where(eq(tierSlots.campaignId, campaignId))
      .orderBy(asc(campaignTiers.position));
  }

  async claimSlot(tierId: number): Promise<number | null> {
    // only while the campaign is still published: a close on another replica is seen at once, not after its cache
    const live = sql`exists (select 1 from core.campaigns c where c.id = ${tierSlots.campaignId} and c.status = 'published')`;
    // a place given back by a disqualification first (the row lock serialises takers), then a new one
    const reused = await this.db.execute<{ slot: number }>(sql`
      with t as (select tier_id, vacant[1] as slot from core.tier_slots
                 where tier_id = ${tierId} and cardinality(vacant) > 0
                   and exists (select 1 from core.campaigns c where c.id = campaign_id and c.status = 'published')
                 for update)
      update core.tier_slots s set vacant = s.vacant[2:] from t where s.tier_id = t.tier_id returning t.slot`);
    if (reused.rows[0]) return Number(reused.rows[0].slot);
    const taken = await this.db
      .update(tierSlots)
      .set({ filled: sql`${tierSlots.filled} + 1` })
      .where(and(eq(tierSlots.tierId, tierId), sql`${tierSlots.filled} < ${tierSlots.maxWinners}`, live))
      .returning({ filled: tierSlots.filled });
    return taken[0]?.filled ?? null;
  }

  async releaseSlot(tierId: number, slotNo: number): Promise<void> {
    await this.db.execute(sql`update core.tier_slots set vacant = (select array_agg(x order by x) from unnest(vacant || ${slotNo}::int) x) where tier_id = ${tierId}`);
  }
}
