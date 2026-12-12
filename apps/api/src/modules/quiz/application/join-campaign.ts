import { Inject, Injectable } from '@nestjs/common';
import type { CampaignSummary } from '@finscope/contracts';
import { CLOCK, type Clock } from '../../../shared/kernel/clock.js';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import { CampaignCatalog, phaseOf } from '../../campaigns/index.js';
import { permutation, type HoldingSnapshot } from '../domain/participation.js';
import { PARTICIPATION_REPOSITORY, type ParticipationRepository } from '../ports/participation-repository.js';
import { RANDOMNESS, type Randomness } from '../ports/collaborators.js';
import { CampaignViews } from './campaign-views.js';
import { HoldingEligibility } from './holding-eligibility.js';

@Injectable()
export class JoinCampaign {
  constructor(
    private readonly catalog: CampaignCatalog,
    private readonly views: CampaignViews,
    private readonly holding: HoldingEligibility,
    @Inject(PARTICIPATION_REPOSITORY) private readonly participations: ParticipationRepository,
    @Inject(RANDOMNESS) private readonly random: Randomness,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /**
   * The lobby: sets up the person's own question order and option shuffles before the quiz opens, so the
   * opening second only has to serve a question. People outside the frozen list are told why and never get in.
   */
  async execute(userId: number, onboarded: boolean, campaignId: number): Promise<CampaignSummary> {
    const campaign = await this.catalog.get(campaignId);
    if (!campaign || (!onboarded && !campaign.isOnboarding)) throw new DomainError('not_found', 'campaign_not_found');
    if (phaseOf(campaign, this.clock.now()) === 'closed') throw new DomainError('conflict', 'campaign_closed');

    let tierId: number | null = null;
    let holding: HoldingSnapshot | null = null;
    if (!campaign.isOnboarding && campaign.eligibility === 'holding') {
      // joined already: the tier was settled by the holding at that moment and a new reading never changes it
      const existing = await this.participations.find(campaignId, userId);
      if (existing) return this.views.summary(campaign, { userId, participation: existing }, { withContent: true });
      const { snapshot, tier } = await this.holding.evaluate(userId, campaign);
      if (!tier) throw new DomainError('forbidden', 'not_eligible', { valueUsd: snapshot.valueUsd });
      tierId = tier.id;
      holding = snapshot;
    } else if (!campaign.isOnboarding) {
      // the account must have been frozen in at publish; which wallets it holds today does not matter
      const tier = await this.catalog.eligibleTier(campaignId, userId);
      if (!tier) throw new DomainError('forbidden', 'not_eligible');
      tierId = tier.id;
    }

    const order = permutation(campaign.questions.length, this.random).map((i) => campaign.questions[i]!);
    const participation = await this.participations.create({
      campaignId,
      userId,
      tierId,
      questionOrder: order.map((q) => q.id),
      optionOrders: Object.fromEntries(order.map((q) => [String(q.id), permutation(q.options.length, this.random)])),
      holding,
    });
    return this.views.summary(campaign, { userId, participation }, { withContent: true });
  }
}
