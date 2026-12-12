import { Inject, Injectable } from '@nestjs/common';
import type { WalletAnalysis } from '@finscope/contracts';
import { CLOCK, type Clock } from '../../../shared/kernel/clock.js';
import { CampaignCatalog, holdingTier } from '../../campaigns/index.js';
import { MarketService } from '../../market/index.js';

/**
 * The console's wallet analysis: CoinGecko's reading of a Solana wallet, plus the live holding campaigns it could join
 * and at which tier. An estimate from CoinGecko's balances; joining re-reads the chain.
 */
@Injectable()
export class WalletInsight {
  constructor(
    private readonly market: MarketService,
    private readonly catalog: CampaignCatalog,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(address: string): Promise<WalletAnalysis> {
    const [{ view, valueOf }, live] = await Promise.all([this.market.walletAnalysis(address), this.catalog.live()]);
    const now = this.clock.now().getTime();
    const campaigns = live
      .filter((c) => c.status === 'published' && c.eligibility === 'holding' && c.tokenAddress && (!c.closesAt || c.closesAt.getTime() > now))
      .map((c) => {
        const valueUsd = valueOf(c.tokenAddress!);
        const tier = holdingTier(c.tiers, valueUsd);
        return { id: c.id, title: c.title, valueUsd, tier: tier?.name ?? null, rewardPerUser: tier?.rewardPerUser ?? null };
      });
    return { ...view, campaigns };
  }
}
