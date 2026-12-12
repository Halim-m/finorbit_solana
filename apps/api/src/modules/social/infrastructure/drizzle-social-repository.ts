import { Injectable } from '@nestjs/common';
import { and, eq, gt, inArray, sql } from 'drizzle-orm';
import { DbContext, isUniqueViolation } from '../../../shared/db/transaction-context.js';
import type { Provider, Requirement, RequirementKind, SocialRepository } from '../ports/social-ports.js';
import { campaignRequirements, requirementChecks, socialChallenges, socialLinks } from './social.schema.js';

const toReq = (r: typeof campaignRequirements.$inferSelect): Requirement => ({ id: r.id, campaignId: r.campaignId, kind: r.kind as RequirementKind, target: r.target });

@Injectable()
export class DrizzleSocialRepository implements SocialRepository {
  constructor(private readonly context: DbContext) {}
  private get db() {
    return this.context.current();
  }

  async requirements(campaignId: number) {
    const rows = await this.db.select().from(campaignRequirements).where(eq(campaignRequirements.campaignId, campaignId)).orderBy(campaignRequirements.id);
    return rows.map(toReq);
  }

  async addRequirement(campaignId: number, kind: RequirementKind, target: string) {
    const [row] = await this.db.insert(campaignRequirements).values({ campaignId, kind, target }).onConflictDoUpdate({ target: [campaignRequirements.campaignId, campaignRequirements.kind, campaignRequirements.target], set: { target } }).returning();
    return toReq(row!);
  }

  async removeRequirement(campaignId: number, id: number) {
    const gone = await this.db.delete(campaignRequirements).where(and(eq(campaignRequirements.id, id), eq(campaignRequirements.campaignId, campaignId))).returning({ id: campaignRequirements.id });
    return gone.length > 0;
  }

  async link(userId: number, provider: Provider) {
    const [row] = await this.db.select({ externalId: socialLinks.externalId }).from(socialLinks).where(and(eq(socialLinks.userId, userId), eq(socialLinks.provider, provider)));
    return row?.externalId ?? null;
  }

  async linkWithLabel(userId: number, provider: Provider) {
    const [row] = await this.db.select({ externalId: socialLinks.externalId, label: socialLinks.label }).from(socialLinks).where(and(eq(socialLinks.userId, userId), eq(socialLinks.provider, provider)));
    return row ?? null;
  }

  async setLabel(userId: number, provider: Provider, label: string) {
    await this.db.update(socialLinks).set({ label }).where(and(eq(socialLinks.userId, userId), eq(socialLinks.provider, provider)));
  }

  async upsertLink(userId: number, provider: Provider, externalId: string, subject: string | null = null, label: string | null = null) {
    try {
      await this.db.insert(socialLinks).values({ userId, provider, externalId, subject, label }).onConflictDoUpdate({ target: [socialLinks.userId, socialLinks.provider], set: { externalId, subject, label, verifiedAt: sql`now()` } });
      return 'ok' as const;
    } catch (e) {
      if (isUniqueViolation(e)) return 'taken' as const;
      throw e;
    }
  }

  async unlink(userId: number, provider: Provider) {
    await this.db.delete(socialLinks).where(and(eq(socialLinks.userId, userId), eq(socialLinks.provider, provider)));
    await this.db.delete(socialChallenges).where(and(eq(socialChallenges.userId, userId), eq(socialChallenges.provider, provider)));
  }

  async createChallenge(userId: number, provider: Provider, code: string, payload: string | null, ttlMinutes: number) {
    const expiresAt = new Date(Date.now() + ttlMinutes * 60_000);
    await this.db.insert(socialChallenges).values({ userId, provider, code, payload, expiresAt }).onConflictDoUpdate({ target: [socialChallenges.userId, socialChallenges.provider], set: { code, payload, expiresAt } });
  }

  async findChallengeByCode(code: string, provider: Provider) {
    const [row] = await this.db.select().from(socialChallenges).where(and(eq(socialChallenges.code, code), eq(socialChallenges.provider, provider), gt(socialChallenges.expiresAt, sql`now()`)));
    return row ? { userId: row.userId, code: row.code, payload: row.payload } : null;
  }

  async findChallengeOf(userId: number, provider: Provider) {
    const [row] = await this.db.select().from(socialChallenges).where(and(eq(socialChallenges.userId, userId), eq(socialChallenges.provider, provider), gt(socialChallenges.expiresAt, sql`now()`)));
    return row ? { code: row.code, payload: row.payload } : null;
  }

  async consumeChallenge(userId: number, provider: Provider, code: string) {
    const gone = await this.db.delete(socialChallenges).where(and(eq(socialChallenges.userId, userId), eq(socialChallenges.provider, provider), eq(socialChallenges.code, code), gt(socialChallenges.expiresAt, sql`now()`))).returning({ userId: socialChallenges.userId });
    return gone.length > 0;
  }

  async setChallengePayload(userId: number, provider: Provider, payload: string) {
    await this.db.update(socialChallenges).set({ payload }).where(and(eq(socialChallenges.userId, userId), eq(socialChallenges.provider, provider)));
  }

  async dropChallenge(userId: number, provider: Provider) {
    await this.db.delete(socialChallenges).where(and(eq(socialChallenges.userId, userId), eq(socialChallenges.provider, provider)));
  }

  async checks(userId: number, campaignId: number) {
    const ids = (await this.requirements(campaignId)).map((r) => r.id);
    if (ids.length === 0) return new Map<number, boolean>();
    const rows = await this.db.select().from(requirementChecks).where(and(eq(requirementChecks.userId, userId), inArray(requirementChecks.requirementId, ids)));
    return new Map(rows.map((r) => [r.requirementId, r.ok]));
  }

  async saveChecks(userId: number, results: { requirementId: number; ok: boolean }[]) {
    for (const r of results) {
      await this.db.insert(requirementChecks).values({ requirementId: r.requirementId, userId, ok: r.ok })
        .onConflictDoUpdate({ target: [requirementChecks.requirementId, requirementChecks.userId], set: { ok: r.ok, checkedAt: sql`now()` } });
    }
  }

  async isWinner(userId: number, campaignId: number) {
    const result = await this.db.execute(sql`select count(*)::int as n from core.entitlements where user_id = ${userId} and campaign_id = ${campaignId} and status = 'won'`);
    return ((result.rows[0] as { n: number }).n) > 0;
  }

  async deleteForUser(userId: number) {
    await this.db.delete(socialLinks).where(eq(socialLinks.userId, userId));
    await this.db.delete(socialChallenges).where(eq(socialChallenges.userId, userId));
    await this.db.delete(requirementChecks).where(eq(requirementChecks.userId, userId));
  }

  async moveAccount(fromUserId: number, intoUserId: number) {
    // where both accounts linked the same kind of account, the keeper's stays
    await this.db.execute(sql`delete from core.social_links a using core.social_links b where a.user_id = ${fromUserId} and b.user_id = ${intoUserId} and b.provider = a.provider`);
    await this.db.update(socialLinks).set({ userId: intoUserId }).where(eq(socialLinks.userId, fromUserId));
    await this.db.delete(socialChallenges).where(eq(socialChallenges.userId, fromUserId));
    await this.db.execute(sql`delete from core.requirement_checks a using core.requirement_checks b where a.user_id = ${fromUserId} and b.user_id = ${intoUserId} and b.requirement_id = a.requirement_id`);
    await this.db.update(requirementChecks).set({ userId: intoUserId }).where(eq(requirementChecks.userId, fromUserId));
  }
}
