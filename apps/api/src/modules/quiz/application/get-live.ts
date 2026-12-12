import { Inject, Injectable } from '@nestjs/common';
import type { LiveView, ResultView } from '@finscope/contracts';
import { CLOCK, type Clock } from '../../../shared/kernel/clock.js';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import { CampaignCatalog, msUntil, phaseOf } from '../../campaigns/index.js';
import { PARTICIPATION_REPOSITORY, type ParticipationRepository } from '../ports/participation-repository.js';

const LIVE_CACHE_MS = 1000;

@Injectable()
export class GetLive {
  private readonly cache = new Map<number, { at: number; tiers: LiveView['tiers'] }>();

  constructor(
    private readonly catalog: CampaignCatalog,
    @Inject(PARTICIPATION_REPOSITORY) private readonly participations: ParticipationRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** Remaining places, memoised for a second per process: thousands of idle apps polling cost one query. */
  async live(campaignId: number, onboarded: boolean): Promise<LiveView> {
    const campaign = await this.catalog.get(campaignId);
    // the same door as the campaign itself: before the intro is solved, only the intro exists
    if (!campaign || (!onboarded && !campaign.isOnboarding)) throw new DomainError('not_found', 'campaign_not_found');
    const now = this.clock.now();
    const hit = this.cache.get(campaignId);
    let tiers = hit && now.getTime() - hit.at < LIVE_CACHE_MS ? hit.tiers : null;
    if (!tiers) {
      tiers = (await this.catalog.slots(campaignId)).map((s) => ({ name: s.name, maxWinners: s.maxWinners, filled: s.filled }));
      this.cache.set(campaignId, { at: now.getTime(), tiers });
    }
    return { phase: phaseOf(campaign, now), opensInMs: msUntil(campaign.opensAt, now), closesInMs: msUntil(campaign.closesAt, now), tiers };
  }

  async result(userId: number, campaignId: number): Promise<ResultView> {
    const participation = await this.participations.find(campaignId, userId);
    if (!participation) throw new DomainError('not_found', 'not_joined');
    return {
      outcome: participation.outcome,
      slotNo: participation.slotNo,
      completed: participation.completedAt !== null,
    };
  }
}
