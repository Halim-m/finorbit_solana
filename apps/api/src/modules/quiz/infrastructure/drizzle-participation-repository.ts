import { Injectable } from '@nestjs/common';
import type { AnswerResult } from '@finscope/contracts';
import { and, eq, notInArray, sql } from 'drizzle-orm';
import { DbContext } from '../../../shared/db/transaction-context.js';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import type { Outcome, Participation } from '../domain/participation.js';
import type { ParticipationPatch, ParticipationRepository } from '../ports/participation-repository.js';
import { answers, participations } from './quiz.schema.js';

const toParticipation = (row: typeof participations.$inferSelect): Participation => ({
  id: row.id,
  campaignId: row.campaignId,
  userId: row.userId,
  tierId: row.tierId,
  questionOrder: row.questionOrder,
  optionOrders: row.optionOrders,
  currentIndex: row.currentIndex,
  servedAt: row.servedAt,
  lockoutUntil: row.lockoutUntil,
  wrongAnswers: row.wrongAnswers,
  completedAt: row.completedAt,
  outcome: row.outcome as Outcome | null,
  slotNo: row.slotNo,
  flags: row.flags,
  holding: row.holding ?? null,
});

@Injectable()
export class DrizzleParticipationRepository implements ParticipationRepository {
  constructor(private readonly context: DbContext) {}

  private get db() {
    return this.context.current();
  }

  async create(input: Pick<Participation, 'campaignId' | 'userId' | 'tierId' | 'questionOrder' | 'optionOrders'> & Partial<Pick<Participation, 'holding'>>) {
    await this.db.insert(participations).values({ ...input, holding: input.holding ?? null }).onConflictDoNothing({ target: [participations.campaignId, participations.userId] });
    return (await this.find(input.campaignId, input.userId))!;
  }

  async find(campaignId: number, userId: number) {
    const [row] = await this.db.select().from(participations)
      .where(and(eq(participations.campaignId, campaignId), eq(participations.userId, userId)));
    return row ? toParticipation(row) : null;
  }

  async lock(campaignId: number, userId: number) {
    const [row] = await this.db.select().from(participations)
      .where(and(eq(participations.campaignId, campaignId), eq(participations.userId, userId))).for('update');
    return row ? toParticipation(row) : null;
  }

  async update(id: number, patch: ParticipationPatch) {
    await this.db.update(participations).set(patch).where(eq(participations.id, id));
  }

  async listForUser(userId: number) {
    const rows = await this.db.select({
      campaignId: participations.campaignId, outcome: participations.outcome, tierId: participations.tierId, holding: participations.holding,
    }).from(participations).where(eq(participations.userId, userId));
    return rows.map((r) => ({ campaignId: r.campaignId, outcome: r.outcome as Outcome | null, tierId: r.tierId, holding: r.holding ?? null }));
  }

  async findAnswer(participationId: number, idemKey: string) {
    const [row] = await this.db.select({ response: answers.response }).from(answers)
      .where(and(eq(answers.participationId, participationId), eq(answers.idemKey, idemKey)));
    return (row?.response as AnswerResult | undefined) ?? null;
  }

  async insertAnswer(answer: Parameters<ParticipationRepository['insertAnswer']>[0]) {
    await this.db.insert(answers).values(answer);
  }

  async nextRunnerUp(campaignId: number, tierId: number, passOver: number[] = []) {
    const [row] = await this.db.select().from(participations)
      .where(and(eq(participations.campaignId, campaignId), eq(participations.tierId, tierId), eq(participations.outcome, 'full'),
        passOver.length ? notInArray(participations.id, passOver) : undefined))
      .orderBy(participations.completedAt).limit(1).for('update');
    return row ? toParticipation(row) : null;
  }

  async now(): Promise<Date> {
    const result = await this.db.execute<{ now: Date }>(sql`select clock_timestamp() as now`);
    return new Date(result.rows[0]!.now);
  }

  async startLockout(id: number, seconds: number): Promise<Date> {
    const [row] = await this.db.update(participations)
      .set({ lockoutUntil: sql`clock_timestamp() + make_interval(secs => ${seconds})` })
      .where(eq(participations.id, id)).returning({ at: participations.lockoutUntil });
    return row!.at!;
  }

  async moveAccount(fromUserId: number, intoUserId: number) {
    // both accounts in one campaign means one person played it twice: that is for a person to look at, not to merge away
    const clash = await this.db.execute(sql`select 1 from core.participations a join core.participations b on b.campaign_id = a.campaign_id and b.user_id = ${intoUserId} where a.user_id = ${fromUserId} limit 1`);
    if (clash.rows.length) throw new DomainError('conflict', 'merge_overlap');
    await this.db.update(participations).set({ userId: intoUserId }).where(eq(participations.userId, fromUserId));
  }
}
