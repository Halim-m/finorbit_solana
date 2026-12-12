import { Inject, Injectable } from '@nestjs/common';
import type { QuestionView } from '@finscope/contracts';
import { CLOCK, type Clock } from '../../../shared/kernel/clock.js';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import { TRANSACTOR, type Transactor } from '../../../shared/kernel/transactor.js';
import { CampaignCatalog, msUntil, phaseOf } from '../../campaigns/index.js';
import { PARTICIPATION_REPOSITORY, type ParticipationRepository } from '../ports/participation-repository.js';

@Injectable()
export class GetQuestion {
  constructor(
    private readonly catalog: CampaignCatalog,
    @Inject(PARTICIPATION_REPOSITORY) private readonly participations: ParticipationRepository,
    @Inject(TRANSACTOR) private readonly transactor: Transactor,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** Never contains the answer: only the prompt and this person's shuffled options. */
  execute(userId: number, campaignId: number): Promise<QuestionView> {
    return this.transactor.run(async () => {
      const campaign = await this.catalog.get(campaignId);
      if (!campaign) throw new DomainError('not_found', 'campaign_not_found');
      const now = this.clock.now();
      if (phaseOf(campaign, now) !== 'open') {
        throw new DomainError('conflict', 'campaign_not_open', { opensInMs: msUntil(campaign.opensAt, now) });
      }
      const participation = await this.participations.lock(campaignId, userId);
      if (!participation) throw new DomainError('conflict', 'not_joined');
      if (participation.completedAt) throw new DomainError('conflict', 'already_finished');

      const dbNow = await this.participations.now();
      const lockedForMs = Math.max(0, (participation.lockoutUntil?.getTime() ?? 0) - dbNow.getTime());
      const questionId = participation.questionOrder[participation.currentIndex]!;
      const question = campaign.questions.find((q) => q.id === questionId)!;
      // the clock for "too fast to be a person" starts when the question is first shown
      if (lockedForMs === 0 && !participation.servedAt) {
        await this.participations.update(participation.id, { servedAt: dbNow });
      }
      const order = participation.optionOrders[String(questionId)]!;
      return {
        id: question.id,
        index: participation.currentIndex,
        total: participation.questionOrder.length,
        prompt: question.prompt,
        options: order.map((original) => question.options[original]!),
        lockedForMs,
      };
    });
  }
}
