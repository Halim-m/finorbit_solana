import { Injectable, Logger } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { CampaignCatalog } from '../../../campaigns/index.js';
import { Insights } from '../../../insights/index.js';
import type { AppAccount, AppAccountsSource, LiveCampaignsSource } from '../../ports/data/sources.js';

/** App accounts and their proven wallets, read through the insights module (the read side over accounts and wallets). */
@Injectable()
export class InsightsAppAccounts implements AppAccountsSource {
  constructor(private readonly insights: Insights) {}

  list(): Promise<AppAccount[]> {
    return this.insights.appAccounts();
  }
}

/**
 * Live campaigns through the campaigns module's catalog. Looked up when needed rather than imported: the campaigns
 * side may depend on the analytics (segment audiences), and a module import both ways would be a cycle.
 */
@Injectable()
export class CatalogLiveCampaigns implements LiveCampaignsSource {
  private readonly logger = new Logger('AnalyticsCampaigns');

  constructor(private readonly modules: ModuleRef) {}

  async live(): Promise<{ id: number; mint: string | null }[]> {
    let catalog: CampaignCatalog;
    try {
      catalog = this.modules.get(CampaignCatalog, { strict: false });
    } catch {
      this.logger.warn('campaign catalog not available');
      return [];
    }
    return (await catalog.live()).map((c) => ({ id: c.id, mint: c.tokenAddress }));
  }
}
