import { Module } from '@nestjs/common';
import { CampaignsModule } from '../campaigns/index.js';
import { IdentityModule } from '../identity/index.js';
import { SocialModule } from '../social/index.js';
import { WalletsModule } from '../wallets/index.js';
import { ClaimAction } from './application/claim-action.js';
import { Claims } from './application/claims.js';
import { GetEarnings, GetLeaderboard } from './application/earnings.js';
import { PayoutAdmin } from './application/payout.js';
import { RewardsEvents } from './application/rewards-events.js';
import { ActionsController } from './http/actions.controller.js';
import { PayoutAdminController, RewardsController } from './http/rewards.controller.js';
import { DrizzleDistributionRepository, DrizzleEntitlementRepository } from './infrastructure/drizzle-rewards-repositories.js';
import { SolanaRewardChain } from './infrastructure/solana-reward-chain.js';
import { IdentityAccountStatus, SocialRequirementsRecheck, WalletsPayoutAddresses } from './infrastructure/wallets-adapter.js';
import { ACCOUNT_STATUS, DISTRIBUTION_REPOSITORY, ENTITLEMENT_REPOSITORY, PAYOUT_ADDRESSES, REWARD_CHAIN, SOCIAL_RECHECK } from './ports/rewards-ports.js';

@Module({
  imports: [IdentityModule, CampaignsModule, WalletsModule, SocialModule],
  controllers: [RewardsController, PayoutAdminController, ActionsController],
  providers: [
    RewardsEvents, GetEarnings, GetLeaderboard, PayoutAdmin, Claims, ClaimAction,
    { provide: ENTITLEMENT_REPOSITORY, useClass: DrizzleEntitlementRepository },
    { provide: DISTRIBUTION_REPOSITORY, useClass: DrizzleDistributionRepository },
    { provide: PAYOUT_ADDRESSES, useClass: WalletsPayoutAddresses },
    { provide: ACCOUNT_STATUS, useClass: IdentityAccountStatus },
    { provide: SOCIAL_RECHECK, useClass: SocialRequirementsRecheck },
    { provide: REWARD_CHAIN, useClass: SolanaRewardChain },
  ],
  exports: [GetLeaderboard],
})
export class RewardsModule {}
