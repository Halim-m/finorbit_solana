import { Inject, Injectable } from '@nestjs/common';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import { EVENT_BUS, type EventBus } from '../../../shared/kernel/events.js';
import { TRANSACTOR, type Transactor } from '../../../shared/kernel/transactor.js';
import { CampaignCatalog } from '../../campaigns/index.js';
import { WINNER_CHECKS, type WinnerChecks } from '../ports/collaborators.js';
import { PARTICIPATION_REPOSITORY, type ParticipationRepository } from '../ports/participation-repository.js';

/**
 * Removes a winner (fraud review, failed social check) and hands the place to the next finisher in the same
 * tier. The rewards module refuses once a payout has been prepared, which rolls the whole change back.
 */
@Injectable()
export class DisqualifyWinner {
  constructor(
    @Inject(PARTICIPATION_REPOSITORY) private readonly participations: ParticipationRepository,
    @Inject(TRANSACTOR) private readonly transactor: Transactor,
    @Inject(EVENT_BUS) private readonly events: EventBus,
    @Inject(WINNER_CHECKS) private readonly winners: WinnerChecks,
    private readonly catalog: CampaignCatalog,
  ) {}

  execute(campaignId: number, userId: number, reason: string): Promise<{ promoted: number | null }> {
    return this.transactor.run(async () => {
      const out = await this.participations.lock(campaignId, userId);
      if (!out || out.outcome !== 'won' || out.tierId === null || out.slotNo === null) {
        throw new DomainError('conflict', 'not_a_winner');
      }
      await this.participations.update(out.id, { outcome: 'disqualified', flags: [...out.flags, `disqualified:${reason}`] });
      await this.events.emit('participant.disqualified', { campaignId, userId });

      // the place goes to the earliest finisher who can actually be paid: someone banned or without a payout wallet
      // is passed over (and stays a finisher), so nobody can block a removal by emptying their wallets
      const passedOver: number[] = [];
      for (;;) {
        const next = await this.participations.nextRunnerUp(campaignId, out.tierId, passedOver);
        if (!next) break;
        if (!(await this.winners.canWin(next.userId))) {
          passedOver.push(next.id);
          continue;
        }
        await this.participations.update(next.id, { outcome: 'won', slotNo: out.slotNo });
        await this.events.emit('participant.won', { campaignId, userId: next.userId, tierId: out.tierId, slotNo: out.slotNo });
        return { promoted: next.userId };
      }
      // nobody yet: while the campaign is open, the next person to finish takes this place
      await this.catalog.releaseSlot(out.tierId, out.slotNo);
      return { promoted: null };
    });
  }
}
