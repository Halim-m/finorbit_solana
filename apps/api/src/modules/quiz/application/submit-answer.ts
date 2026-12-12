import { Inject, Injectable } from '@nestjs/common';
import type { AnswerResult } from '@finscope/contracts';
import { CLOCK, type Clock } from '../../../shared/kernel/clock.js';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import { EVENT_BUS, type EventBus } from '../../../shared/kernel/events.js';
import { TRANSACTOR, type Transactor } from '../../../shared/kernel/transactor.js';
import { CampaignCatalog, msUntil, phaseOf, type Campaign } from '../../campaigns/index.js';
import { FAST_ANSWER_MS, originalOption, type Participation } from '../domain/participation.js';
import { PARTICIPATION_REPOSITORY, type ParticipationRepository } from '../ports/participation-repository.js';

export interface AnswerCommand {
  questionId: number;
  option: number;
  idemKey: string;
}

/**
 * The heart of the quiz. One transaction per answer, serialised per person by a row lock; the server alone
 * decides what is correct, when the lockout ends and who gets a winner place.
 */
@Injectable()
export class SubmitAnswer {
  constructor(
    private readonly catalog: CampaignCatalog,
    @Inject(PARTICIPATION_REPOSITORY) private readonly participations: ParticipationRepository,
    @Inject(TRANSACTOR) private readonly transactor: Transactor,
    @Inject(EVENT_BUS) private readonly events: EventBus,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(userId: number, campaignId: number, command: AnswerCommand): Promise<AnswerResult> {
    const result = await this.transactor.run(() => this.answer(userId, campaignId, command));
    // announced after the commit, so nobody reacts to a finish that rolled back
    if (result.outcome === 'done') await this.events.emit('onboarding.completed', { userId });
    return result;
  }

  private async answer(userId: number, campaignId: number, command: AnswerCommand): Promise<AnswerResult> {
    const campaign = await this.catalog.get(campaignId);
    if (!campaign) throw new DomainError('not_found', 'campaign_not_found');
    const participation = await this.participations.lock(campaignId, userId);
    if (!participation) throw new DomainError('conflict', 'not_joined');

    // a retried request gets the answer it got the first time, whatever has happened since
    const earlier = await this.participations.findAnswer(participation.id, command.idemKey);
    if (earlier) return earlier;

    if (participation.completedAt) throw new DomainError('conflict', 'already_finished');
    const now = this.clock.now();
    if (phaseOf(campaign, now) !== 'open') {
      throw new DomainError('conflict', 'campaign_not_open', { opensInMs: msUntil(campaign.opensAt, now) });
    }

    const dbNow = await this.participations.now();
    const lockedForMs = (participation.lockoutUntil?.getTime() ?? 0) - dbNow.getTime();
    if (lockedForMs > 0) throw new DomainError('conflict', 'locked_out', { retryAfterMs: lockedForMs });

    const questionId = participation.questionOrder[participation.currentIndex]!;
    if (command.questionId !== questionId) throw new DomainError('conflict', 'wrong_question');
    const question = campaign.questions.find((q) => q.id === questionId)!;
    const original = originalOption(participation.optionOrders[String(questionId)]!, command.option);
    if (original === null) throw new DomainError('invalid', 'invalid_option');

    const correct = original === question.correctIndex;
    const latencyMs = participation.servedAt ? dbNow.getTime() - participation.servedAt.getTime() : null;
    const flags = latencyMs !== null && latencyMs < FAST_ANSWER_MS && !participation.flags.includes('fast_answer')
      ? [...participation.flags, 'fast_answer'] : participation.flags;

    const result = correct
      ? await this.advance(participation, campaign, dbNow, flags)
      : await this.penalise(participation, campaign, flags);

    await this.participations.insertAnswer({
      participationId: participation.id, questionId, idemKey: command.idemKey, optionIndex: original,
      correct, answeredAt: dbNow, latencyMs, response: result,
    });
    return result;
  }

  private async penalise(participation: Participation, campaign: Campaign, flags: string[]): Promise<AnswerResult> {
    const until = await this.participations.startLockout(participation.id, campaign.penaltySeconds);
    // the clock for "too fast to be a person" restarts when answering is allowed again: the question can be read during
    // the lockout, so an answer fired the moment it ends is as suspicious as one fired the moment it is shown
    await this.participations.update(participation.id, { wrongAnswers: participation.wrongAnswers + 1, servedAt: until, flags });
    const retryAfterMs = Math.max(0, until.getTime() - (await this.participations.now()).getTime());
    return { correct: false, retryAfterMs, finished: false, outcome: null, slotNo: null };
  }

  private async advance(participation: Participation, campaign: Campaign, dbNow: Date, flags: string[]): Promise<AnswerResult> {
    const next = participation.currentIndex + 1;
    if (next < participation.questionOrder.length) {
      await this.participations.update(participation.id, { currentIndex: next, servedAt: null, flags });
      return { correct: true, retryAfterMs: 0, finished: false, outcome: null, slotNo: null };
    }

    // last question: the finish time is the database's, and the slot is one conditional UPDATE as the final step
    let outcome: 'won' | 'full' | 'done' = 'done';
    let slotNo: number | null = null;
    if (!campaign.isOnboarding && participation.tierId !== null) {
      slotNo = await this.catalog.claimSlot(participation.tierId);
      outcome = slotNo === null ? 'full' : 'won';
      if (slotNo !== null) {
        await this.events.emit('participant.won', {
          campaignId: campaign.id, userId: participation.userId, tierId: participation.tierId, slotNo,
        });
      }
    }
    await this.participations.update(participation.id, {
      currentIndex: next, servedAt: null, completedAt: dbNow, outcome, slotNo, flags,
    });
    return { correct: true, retryAfterMs: 0, finished: true, outcome, slotNo };
  }
}
