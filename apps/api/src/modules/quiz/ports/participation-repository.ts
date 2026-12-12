import type { AnswerResult } from '@finscope/contracts';
import type { Participation } from '../domain/participation.js';

export type ParticipationPatch = Partial<
  Pick<Participation, 'tierId' | 'currentIndex' | 'servedAt' | 'wrongAnswers' | 'completedAt' | 'outcome' | 'slotNo' | 'flags'>
>;

export interface ParticipationRepository {
  /** Creates it, or returns the one that already exists (joining twice is harmless). */
  create(
    input: Pick<Participation, 'campaignId' | 'userId' | 'tierId' | 'questionOrder' | 'optionOrders'> & Partial<Pick<Participation, 'holding'>>,
  ): Promise<Participation>;
  find(campaignId: number, userId: number): Promise<Participation | null>;
  /** Locks the row: answers of one person are processed one at a time. */
  lock(campaignId: number, userId: number): Promise<Participation | null>;
  update(id: number, patch: ParticipationPatch): Promise<void>;
  listForUser(userId: number): Promise<(Pick<Participation, 'campaignId' | 'outcome' | 'tierId' | 'holding'>)[]>;
  findAnswer(participationId: number, idemKey: string): Promise<AnswerResult | null>;
  insertAnswer(answer: {
    participationId: number; questionId: number; idemKey: string; optionIndex: number;
    correct: boolean; answeredAt: Date; latencyMs: number | null; response: AnswerResult;
  }): Promise<void>;
  /** The earliest finisher in the tier who missed a place: next in line when a winner is removed. */
  /** The earliest finisher left without a place in the tier, skipping `passOver`. */
  nextRunnerUp(campaignId: number, tierId: number, passOver?: number[]): Promise<Participation | null>;
  /** The database's clock: lockouts and finish order must not depend on which replica answered. */
  now(): Promise<Date>;
  /** Starts the lockout from the database's clock and returns when it ends. */
  startLockout(id: number, seconds: number): Promise<Date>;
  /** Merging accounts: what the old account holds becomes the keeper's. */
  moveAccount(fromUserId: number, intoUserId: number): Promise<void>;
}

export const PARTICIPATION_REPOSITORY = Symbol('ParticipationRepository');
