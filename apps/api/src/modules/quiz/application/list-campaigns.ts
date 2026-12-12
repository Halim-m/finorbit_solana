import { Inject, Injectable } from '@nestjs/common';
import type { CampaignSummary } from '@finscope/contracts';
import { CampaignCatalog } from '../../campaigns/index.js';
import { PARTICIPATION_REPOSITORY, type ParticipationRepository } from '../ports/participation-repository.js';
import { CampaignViews } from './campaign-views.js';

@Injectable()
export class ListCampaigns {
  constructor(
    private readonly catalog: CampaignCatalog,
    private readonly views: CampaignViews,
    @Inject(PARTICIPATION_REPOSITORY) private readonly participations: ParticipationRepository,
  ) {}

  /** Until the intro campaign is solved that is all there is to see; afterwards everything that is live. */
  async execute(userId: number, onboarded: boolean): Promise<{ onboardingRequired: boolean; campaigns: CampaignSummary[] }> {
    const [live, mine] = await Promise.all([this.catalog.live(), this.participations.listForUser(userId)]);
    const outcomeOf = new Map(mine.map((p) => [p.campaignId, p]));
    const visible = live.filter((c) => (onboarded ? !c.isOnboarding : c.isOnboarding && c.status === 'published'));
    const campaigns = await Promise.all(
      visible.map((c) => this.views.summary(c, { userId, participation: outcomeOf.get(c.id) ?? null })),
    );
    return { onboardingRequired: !onboarded, campaigns };
  }
}
