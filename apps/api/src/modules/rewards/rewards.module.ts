import { ClaimSync } from './application/claim-sync.js';
import { Module } from '@nestjs/common';
import { CampaignsModule } from '../campaigns/index.js';
import { IdentityModule } from '../identity/index.js';
import { SocialModule } from '../social/index.js';
import { WalletsModule } from '../wallets/index.js';
import { GetClaim, GetEarnings, GetLeaderboard } from './application/earnings.js';
import { PayoutAdmin } from './application/payout.js';
import { RewardsEvents } from './application/rewards-events.js';
import { PayoutAdminController, RewardsController } from './http/rewards.controller.js';
import { DrizzleDistributionRepository, DrizzleEntitlementRepository } from './infrastructure/drizzle-rewards-repositories.js';
import { ViemDistributionChain } from './infrastructure/viem-distribution-chain.js';
import { IdentityAccountStatus, SocialRequirementsRecheck, WalletsPayoutAddresses } from './infrastructure/wallets-adapter.js';
import { ACCOUNT_STATUS, DISTRIBUTION_CHAIN, DISTRIBUTION_REPOSITORY, ENTITLEMENT_REPOSITORY, PAYOUT_ADDRESSES, SOCIAL_RECHECK } from './ports/rewards-ports.js';

@Module({
  imports: [IdentityModule, CampaignsModule, WalletsModule, SocialModule],
  controllers: [RewardsController, PayoutAdminController],
  providers: [
    RewardsEvents, GetEarnings, GetLeaderboard, GetClaim, PayoutAdmin, ClaimSync,
    { provide: ENTITLEMENT_REPOSITORY, useClass: DrizzleEntitlementRepository },
    { provide: DISTRIBUTION_REPOSITORY, useClass: DrizzleDistributionRepository },
    { provide: PAYOUT_ADDRESSES, useClass: WalletsPayoutAddresses },
    { provide: ACCOUNT_STATUS, useClass: IdentityAccountStatus },
    { provide: SOCIAL_RECHECK, useClass: SocialRequirementsRecheck },
    { provide: DISTRIBUTION_CHAIN, useClass: ViemDistributionChain },
  ],
  exports: [GetLeaderboard],
})
export class RewardsModule {}
