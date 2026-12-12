import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/index.js';
import { MarketModule } from '../market/index.js';
import { WalletsModule } from '../wallets/index.js';
import { CampaignAdmin } from './application/campaign-admin.js';
import { CampaignCatalog } from './application/campaign-catalog.js';
import { CampaignAdminController } from './http/campaign-admin.controller.js';
import { DrizzleCampaignRepository } from './infrastructure/drizzle-campaign-repository.js';
import { WalletsOwnersAdapter } from './infrastructure/wallets-adapter.js';
import { CAMPAIGN_REPOSITORY, WALLET_OWNERS } from './ports/campaign-repository.js';

@Module({
  imports: [IdentityModule, WalletsModule, MarketModule],
  controllers: [CampaignAdminController],
  providers: [CampaignAdmin, CampaignCatalog, { provide: CAMPAIGN_REPOSITORY, useClass: DrizzleCampaignRepository },
    { provide: WALLET_OWNERS, useClass: WalletsOwnersAdapter },
  ],
  exports: [CampaignCatalog],
})
export class CampaignsModule {}
