import { Inject, Injectable } from '@nestjs/common';
import type { CampaignSummary } from '@finscope/contracts';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import { CampaignCatalog } from '../../campaigns/index.js';
import { PARTICIPATION_REPOSITORY, type ParticipationRepository } from '../ports/participation-repository.js';
import { CampaignViews } from './campaign-views.js';

@Injectable()
export class GetCampaign {
  constructor(
    private readonly catalog: CampaignCatalog,
    private readonly views: CampaignViews,
    @Inject(PARTICIPATION_REPOSITORY) private readonly participations: ParticipationRepository,
  ) {}

  async execute(userId: number, onboarded: boolean, campaignId: number): Promise<CampaignSummary> {
    const campaign = await this.catalog.get(campaignId);
    // the intro campaign is the only door until it is solved; the rest do not exist yet as far as the caller can tell
    if (!campaign || (!onboarded && !campaign.isOnboarding)) throw new DomainError('not_found', 'campaign_not_found');
    const participation = await this.participations.find(campaignId, userId);
    return this.views.summary(campaign, { userId, participation }, { withContent: true });
  }
}
