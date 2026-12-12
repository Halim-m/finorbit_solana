import { Inject, Injectable } from '@nestjs/common';
import { isSolanaAddress } from '@finscope/chain';
import { COINGECKO_ATTRIBUTION_URL, type EligibilityCheck, type TokenHealth, type TokenMarket } from '@finscope/contracts';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import { CampaignCatalog, type Campaign } from '../../campaigns/index.js';
import { MarketService } from '../../market/index.js';
import { PARTICIPATION_REPOSITORY, type ParticipationRepository } from '../ports/participation-repository.js';
import { HoldingEligibility, holdingTiers } from './holding-eligibility.js';

/** The CoinGecko side of a campaign a participant sees: its token's market and their own holding. */
@Injectable()
export class CampaignMarket {
  constructor(
    private readonly catalog: CampaignCatalog,
    private readonly market: MarketService,
    private readonly holding: HoldingEligibility,
    @Inject(PARTICIPATION_REPOSITORY) private readonly participations: ParticipationRepository,
  ) {}

  private async visible(onboarded: boolean, campaignId: number): Promise<Campaign> {
    const campaign = await this.catalog.get(campaignId);
    if (!campaign || (!onboarded && !campaign.isOnboarding)) throw new DomainError('not_found', 'campaign_not_found');
    return campaign;
  }

  async card(onboarded: boolean, campaignId: number): Promise<TokenMarket> {
    const campaign = await this.visible(onboarded, campaignId);
    if (!campaign.tokenAddress || !isSolanaAddress(campaign.tokenAddress)) throw new DomainError('not_found', 'no_token');
    return this.market.tokenMarket(campaign.tokenAddress);
  }

  async health(onboarded: boolean, campaignId: number): Promise<TokenHealth> {
    const campaign = await this.visible(onboarded, campaignId);
    if (!campaign.tokenAddress || !isSolanaAddress(campaign.tokenAddress)) throw new DomainError('not_found', 'no_token');
    return this.market.tokenHealth(campaign.tokenAddress);
  }

  /** A fresh reading of the caller's holding and the tier it would give now; never changes a tier already joined with. */
  async check(userId: number, onboarded: boolean, campaignId: number): Promise<EligibilityCheck> {
    const campaign = await this.visible(onboarded, campaignId);
    const { snapshot, tier } = await this.holding.evaluate(userId, campaign);
    const joined = await this.participations.find(campaignId, userId);
    const tiers = holdingTiers(campaign);
    return {
      rule: 'holding',
      mint: campaign.tokenAddress!,
      snapshot,
      tier: tier ? tiers.find((t) => t.name === tier.name && t.minHoldingUsd === tier.minHoldingUsd) ?? null : null,
      joinedTier: joined ? campaign.tiers.find((t) => t.id === joined.tierId)?.name ?? null : null,
      source: 'coingecko',
      attributionUrl: COINGECKO_ATTRIBUTION_URL,
    };
  }
}
