import { Inject, Injectable } from '@nestjs/common';
import type { EarningsResponse, LeaderboardResponse } from '@finscope/contracts';
import { CampaignCatalog } from '../../campaigns/index.js';
import { NicknameDirectory } from '../../identity/index.js';
import { ANONYMOUS_LABEL, toTokens } from '../domain/money.js';
import { Claims } from './claims.js';
import {
  DISTRIBUTION_REPOSITORY,
  ENTITLEMENT_REPOSITORY,
  type DistributionRepository,
  type EntitlementRepository,
} from '../ports/rewards-ports.js';

@Injectable()
export class GetEarnings {
  constructor(
    @Inject(ENTITLEMENT_REPOSITORY) private readonly entitlements: EntitlementRepository,
    @Inject(DISTRIBUTION_REPOSITORY) private readonly distributions: DistributionRepository,
    private readonly catalog: CampaignCatalog,
    private readonly claims: Claims,
  ) {}

  async execute(userId: number): Promise<EarningsResponse> {
    let mine = await this.entitlements.forUser(userId);
    // a claim lands on chain from the winner's wallet (in the app or a Blink): learn of it before showing what is still claimable
    if (await this.claims.sync(mine)) mine = await this.entitlements.forUser(userId);
    let total = 0n;
    let claimable = 0n;
    const items: EarningsResponse['items'] = [];
    for (const e of mine) {
      const [campaign, distribution] = await Promise.all([this.catalog.get(e.campaignId), this.distributions.find(e.campaignId)]);
      const status =
        e.status === 'void' ? 'void'
        : e.claimedAt ? 'claimed'
        : distribution?.status === 'funded' && e.inPayout ? 'claimable'
        : 'pending';
      if (e.status === 'won') total += e.amountUnits;
      if (status === 'claimable') claimable += e.amountUnits;
      items.push({
        campaignId: e.campaignId,
        title: campaign?.title ?? { tr: '', en: '' },
        amountUnits: e.amountUnits.toString(),
        amount: toTokens(e.amountUnits),
        status,
        claimDeadline: (distribution?.deadline ?? campaign?.claimDeadline)?.toISOString() ?? null,
        social: e.socialStatus,
        claimTx: e.claimTx,
      });
    }
    return { totalUnits: total.toString(), total: toTokens(total), claimableUnits: claimable.toString(), claimable: toTokens(claimable), items };
  }
}

@Injectable()
export class GetLeaderboard {
  constructor(
    @Inject(ENTITLEMENT_REPOSITORY) private readonly entitlements: EntitlementRepository,
    private readonly nicknames: NicknameDirectory,
  ) {}

  async execute(userId: number, limit = 50): Promise<LeaderboardResponse> {
    const [rows, mine] = await Promise.all([this.entitlements.leaderboard(limit), this.entitlements.totalFor(userId)]);
    const names = await this.nicknames.nicknamesOf(rows.map((r) => r.userId));
    return {
      top: rows.map((r, i) => ({ rank: i + 1, label: names.get(r.userId) ?? ANONYMOUS_LABEL, earned: toTokens(r.totalUnits) })),
      me: mine > 0n ? { rank: (await this.entitlements.countAbove(mine)) + 1, earned: toTokens(mine) } : null,
    };
  }
}
