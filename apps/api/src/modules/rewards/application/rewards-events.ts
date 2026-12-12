import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import { EVENT_BUS, type EventBus } from '../../../shared/kernel/events.js';
import { CampaignCatalog } from '../../campaigns/index.js';
import { Requirements } from '../../social/index.js';
import { toUnits } from '../domain/money.js';
import { DISTRIBUTION_REPOSITORY, ENTITLEMENT_REPOSITORY, PAYOUT_ADDRESSES, type DistributionRepository, type EntitlementRepository, type PayoutAddresses } from '../ports/rewards-ports.js';

/**
 * Wins become entitlements. These handlers run inside the transaction that decided the win, so the two exist
 * together or not at all, and the reward amount and address are frozen at that moment.
 */
@Injectable()
export class RewardsEvents implements OnModuleInit {
  constructor(
    @Inject(EVENT_BUS) private readonly events: EventBus,
    @Inject(ENTITLEMENT_REPOSITORY) private readonly entitlements: EntitlementRepository,
    @Inject(DISTRIBUTION_REPOSITORY) private readonly distributions: DistributionRepository,
    @Inject(PAYOUT_ADDRESSES) private readonly addresses: PayoutAddresses,
    private readonly catalog: CampaignCatalog,
    private readonly requirements: Requirements,
  ) {}

  onModuleInit(): void {
    this.events.on('participant.won', async ({ campaignId, userId, tierId, slotNo }) => {
      const campaign = await this.catalog.get(campaignId);
      const tier = campaign?.tiers.find((t) => t.id === tierId);
      if (!campaign || !tier) throw new DomainError('not_found', 'campaign_not_found');
      const address = await this.addresses.payoutAddressOf(userId);
      if (!address) throw new DomainError('conflict', 'no_payout_wallet');
      await this.entitlements.insertWin({
        campaignId, userId, tierId, slotNo, amountUnits: toUnits(tier.rewardPerUser), address,
        status: 'won', socialStatus: (await this.requirements.hasFor(campaignId)) ? 'pending' : 'not_required',
      });
    });
    // every reward step passed: the winner is payable now
    this.events.on('social.verified', ({ campaignId, userId }) => this.entitlements.setSocialStatus(campaignId, userId, 'verified'));
    // steps added after the wins apply to those winners too; removing the last one frees anyone still pending.
    // Once the payout is funded winners can claim, so nothing changes any more.
    this.events.on('social.requirements_changed', async ({ campaignId, required }) => {
      const status = (await this.distributions.find(campaignId))?.status;
      if (status === 'funded' || status === 'legacy') return;
      await this.entitlements.resetSocial(campaignId, required);
    });
    this.events.on('account.merged', ({ fromUserId, intoUserId }) => this.entitlements.moveAccount(fromUserId, intoUserId));
    this.events.on('participant.disqualified', ({ campaignId, userId }) => this.entitlements.voidFor(campaignId, userId));
  }
}
