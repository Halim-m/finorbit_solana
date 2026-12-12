import { Inject, Injectable } from '@nestjs/common';
import type { HoldingTierView } from '@finscope/contracts';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import { holdingTier, type Campaign, type Tier } from '../../campaigns/index.js';
import type { HoldingSnapshot } from '../domain/participation.js';
import { HOLDINGS, type Holdings } from '../ports/collaborators.js';

type HoldingCampaign = Pick<Campaign, 'tokenAddress' | 'tiers' | 'eligibility'>;

/** The tiers of a holding campaign as a participant sees them, cheapest first. */
export function holdingTiers(campaign: Pick<Campaign, 'tiers'>): HoldingTierView[] {
  return campaign.tiers
    .filter((t) => t.minHoldingUsd !== null)
    .map((t) => ({ name: t.name, minHoldingUsd: t.minHoldingUsd!, rewardPerUser: t.rewardPerUser, maxWinners: t.maxWinners }))
    .sort((a, b) => Number(a.minHoldingUsd) - Number(b.minHoldingUsd));
}

/**
 * Holding campaigns: values what the person holds of the campaign token across their proven Solana wallets (mainnet
 * balance × CoinGecko's onchain price) and gives the highest tier whose minimum it meets.
 */
@Injectable()
export class HoldingEligibility {
  constructor(@Inject(HOLDINGS) private readonly holdings: Holdings) {}

  async evaluate(userId: number, campaign: HoldingCampaign): Promise<{ snapshot: HoldingSnapshot; tier: Tier | null }> {
    if (campaign.eligibility !== 'holding' || !campaign.tokenAddress) throw new DomainError('conflict', 'not_a_holding_campaign');
    const wallets = await this.holdings.solanaWallets(userId);
    if (wallets.length === 0) throw new DomainError('forbidden', 'solana_wallet_required');
    const snapshot = await this.holdings.value(wallets, campaign.tokenAddress);
    return { snapshot, tier: holdingTier(campaign.tiers, snapshot.valueUsd) };
  }
}
