import { Inject, Injectable } from '@nestjs/common';
import type { CampaignSummary } from '@finscope/contracts';
import { CLOCK, type Clock } from '../../../shared/kernel/clock.js';
import { msUntil, phaseOf, type Campaign, CampaignCatalog } from '../../campaigns/index.js';
import type { Participation } from '../domain/participation.js';
import { holdingTiers } from './holding-eligibility.js';

type Summarisable = Omit<Campaign, 'questions'>;

/** Builds what a participant sees of a campaign: its phase as durations, their eligibility and where they stand. */
@Injectable()
export class CampaignViews {
  constructor(
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly catalog: CampaignCatalog,
  ) {}

  async summary(
    campaign: Summarisable,
    caller: { userId: number; participation: Pick<Participation, 'outcome' | 'tierId' | 'holding'> | null },
    options: { withContent?: boolean } = {},
  ): Promise<CampaignSummary> {
    const now = this.clock.now();
    const byHolding = !campaign.isOnboarding && campaign.eligibility === 'holding';
    // holding campaigns: the tier is the one the person joined with; before joining there is none yet
    const tier = campaign.isOnboarding ? null
      : byHolding ? campaign.tiers.find((t) => t.id === caller.participation?.tierId) ?? null
      : await this.catalog.eligibleTier(campaign.id, caller.userId);
    return {
      id: campaign.id,
      title: campaign.title,
      blurb: campaign.blurb,
      coverUrl: campaign.coverUrl,
      videoUrl: campaign.videoUrl,
      isOnboarding: campaign.isOnboarding,
      phase: phaseOf(campaign as Campaign, now),
      opensInMs: msUntil(campaign.opensAt, now),
      closesInMs: msUntil(campaign.closesAt, now),
      eligibility: {
        // the intro campaign is for everyone; the rest only for accounts frozen into a tier at publish time
        eligible: campaign.isOnboarding || tier !== null,
        tier: tier ? { name: tier.name, rewardPerUser: tier.rewardPerUser, maxWinners: tier.maxWinners } : null,
        rule: byHolding ? 'holding' : campaign.eligibility === 'segment' ? 'segment' : 'list',
        holding: byHolding && campaign.tokenAddress
          ? { mint: campaign.tokenAddress, tiers: holdingTiers(campaign), snapshot: caller.participation?.holding ?? null }
          : null,
      },
      ...(options.withContent && 'content' in campaign ? { content: (campaign as Campaign).content } : {}),
      joined: caller.participation !== null,
      outcome: caller.participation?.outcome ?? null,
    };
  }
}
