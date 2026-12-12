import { Injectable } from '@nestjs/common';
import { and, asc, eq, gt, inArray, sql } from 'drizzle-orm';
import { DbContext } from '../../../shared/db/transaction-context.js';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import type { Distribution, Entitlement } from '../domain/money.js';
import type { DistributionRepository, EntitlementRepository } from '../ports/rewards-ports.js';
import { distributions, entitlements } from './rewards.schema.js';

const toEntitlement = (r: typeof entitlements.$inferSelect): Entitlement => ({
  id: r.id, campaignId: r.campaignId, userId: r.userId, tierId: r.tierId, slotNo: r.slotNo,
  amountUnits: BigInt(r.amountUnits), address: r.address, status: r.status as Entitlement['status'],
  socialStatus: r.socialStatus as Entitlement['socialStatus'], proof: r.proof, claimedAt: r.claimedAt,
});

@Injectable()
export class DrizzleEntitlementRepository implements EntitlementRepository {
  constructor(private readonly context: DbContext) {}
  private get db() {
    return this.context.current();
  }

  async insertWin(input: Omit<Entitlement, 'id' | 'proof' | 'claimedAt'>) {
    await this.db.insert(entitlements).values({ ...input, amountUnits: input.amountUnits.toString() })
      .onConflictDoUpdate({
        // someone removed earlier and now in line again keeps one row: it comes back as a win with the new place
        target: [entitlements.campaignId, entitlements.userId],
        set: { status: 'won', slotNo: input.slotNo, tierId: input.tierId, amountUnits: input.amountUnits.toString(), address: input.address, socialStatus: input.socialStatus },
      });
  }

  async voidFor(campaignId: number, userId: number) {
    const [dist] = await this.db.select({ s: distributions.status }).from(distributions).where(eq(distributions.campaignId, campaignId));
    if (dist) throw new DomainError('conflict', 'payout_locked');
    await this.db.update(entitlements).set({ status: 'void', proof: null })
      .where(and(eq(entitlements.campaignId, campaignId), eq(entitlements.userId, userId)));
  }

  async forUser(userId: number) {
    return (await this.db.select().from(entitlements).where(eq(entitlements.userId, userId)).orderBy(sql`${entitlements.id} desc`)).map(toEntitlement);
  }

  async find(campaignId: number, userId: number) {
    const [row] = await this.db.select().from(entitlements).where(and(eq(entitlements.campaignId, campaignId), eq(entitlements.userId, userId)));
    return row ? toEntitlement(row) : null;
  }

  async forCampaign(campaignId: number) {
    return (await this.db.select().from(entitlements).where(eq(entitlements.campaignId, campaignId)).orderBy(asc(entitlements.slotNo))).map(toEntitlement);
  }

  async setProofs(campaignId: number, proofs: { userId: number; proof: string[] }[]) {
    for (const { userId, proof } of proofs) {
      await this.db.update(entitlements).set({ proof })
        .where(and(eq(entitlements.campaignId, campaignId), eq(entitlements.userId, userId)));
    }
  }

  async setSocialStatus(campaignId: number, userId: number, status: Entitlement['socialStatus']) {
    await this.db.update(entitlements).set({ socialStatus: status })
      .where(and(eq(entitlements.campaignId, campaignId), eq(entitlements.userId, userId)));
  }

  async resetSocial(campaignId: number, required: boolean) {
    const from = required ? ['not_required'] : ['pending', 'failed', 'unavailable'];
    await this.db.update(entitlements).set({ socialStatus: required ? 'pending' : 'not_required' })
      .where(and(eq(entitlements.campaignId, campaignId), eq(entitlements.status, 'won'), sql`${entitlements.claimedAt} is null`, inArray(entitlements.socialStatus, from)));
  }

  async markClaimed(campaignId: number, address: string, txHash: string | null, at: Date) {
    const done = await this.db.update(entitlements).set({ claimedAt: at, claimTx: txHash })
      .where(and(eq(entitlements.campaignId, campaignId), eq(entitlements.address, address.toLowerCase()), sql`${entitlements.claimedAt} is null`))
      .returning({ id: entitlements.id });
    return done.length > 0;
  }

  async leaderboard(limit: number) {
    const total = sql<string>`sum(${entitlements.amountUnits})`;
    const rows = await this.db
      .select({ userId: entitlements.userId, address: sql<string>`max(${entitlements.address})`, total })
      .from(entitlements).where(eq(entitlements.status, 'won'))
      .groupBy(entitlements.userId).orderBy(sql`${total} desc`, sql`min(${entitlements.id})`).limit(limit);
    return rows.map((r) => ({ userId: r.userId, address: r.address, totalUnits: BigInt(r.total) }));
  }

  async totalFor(userId: number) {
    const [row] = await this.db.select({ t: sql<string>`coalesce(sum(${entitlements.amountUnits}), 0)` }).from(entitlements)
      .where(and(eq(entitlements.userId, userId), eq(entitlements.status, 'won')));
    return BigInt(row?.t ?? 0);
  }

  async countAbove(units: bigint) {
    const sums = this.db.select({ total: sql<string>`sum(${entitlements.amountUnits})`.as('total') }).from(entitlements)
      .where(eq(entitlements.status, 'won')).groupBy(entitlements.userId).as('sums');
    const [row] = await this.db.select({ n: sql<number>`count(*)::int` }).from(sums).where(gt(sums.total, units.toString()));
    return row?.n ?? 0;
  }

  async moveAccount(fromUserId: number, intoUserId: number) {
    const clash = await this.db.execute(sql`select 1 from core.entitlements a join core.entitlements b on b.campaign_id = a.campaign_id and b.user_id = ${intoUserId} where a.user_id = ${fromUserId} limit 1`);
    if (clash.rows.length) throw new DomainError('conflict', 'merge_overlap');
    await this.db.update(entitlements).set({ userId: intoUserId }).where(eq(entitlements.userId, fromUserId));
  }
}

@Injectable()
export class DrizzleDistributionRepository implements DistributionRepository {
  constructor(private readonly context: DbContext) {}
  private get db() {
    return this.context.current();
  }

  async find(campaignId: number): Promise<Distribution | null> {
    const [r] = await this.db.select().from(distributions).where(eq(distributions.campaignId, campaignId));
    return r ? {
      campaignId: r.campaignId, chainId: r.chainId, contract: r.contract, token: r.token, root: r.root,
      totalUnits: BigInt(r.totalUnits), deadline: r.deadline, status: r.status as Distribution['status'], fundedTx: r.fundedTx,
    } : null;
  }

  async upsertPrepared(d: Omit<Distribution, 'status' | 'fundedTx'>) {
    const values = { ...d, totalUnits: d.totalUnits.toString(), status: 'prepared', updatedAt: new Date() };
    await this.db.insert(distributions).values(values).onConflictDoUpdate({ target: distributions.campaignId, set: values });
  }

  async markFunded(campaignId: number, txHash: string) {
    await this.db.update(distributions).set({ status: 'funded', fundedTx: txHash, updatedAt: new Date() })
      .where(eq(distributions.campaignId, campaignId));
  }
}
