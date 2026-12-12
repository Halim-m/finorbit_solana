import { Inject, Injectable, Logger } from '@nestjs/common';
import type { PayoutView, WinnersResponse } from '@finscope/contracts';
import { CLOCK, type Clock } from '../../../shared/kernel/clock.js';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import { TRANSACTOR, type Transactor } from '../../../shared/kernel/transactor.js';
import { CampaignCatalog } from '../../campaigns/index.js';
import { isPayable, toTokens } from '../domain/money.js';
import {
  ACCOUNT_STATUS,
  DISTRIBUTION_REPOSITORY,
  ENTITLEMENT_REPOSITORY,
  REWARD_CHAIN,
  SOCIAL_RECHECK,
  type AccountStatus,
  type DistributionRepository,
  type EntitlementRepository,
  type RewardChain,
  type SocialRecheck,
} from '../ports/rewards-ports.js';
import { Claims } from './claims.js';

const amount = (units: bigint | null) => (units === null ? { units: null, tokens: null } : { units: units.toString(), tokens: toTokens(units) });

/**
 * The admin side of paying a campaign: prepare freezes who is paid and how much; the admin sends that much USDC to
 * the treasury; the funding check reads the treasury's balance on chain and only then lets winners claim.
 */
@Injectable()
export class PayoutAdmin {
  private readonly log = new Logger('PayoutAdmin');

  constructor(
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(ENTITLEMENT_REPOSITORY) private readonly entitlements: EntitlementRepository,
    @Inject(DISTRIBUTION_REPOSITORY) private readonly distributions: DistributionRepository,
    @Inject(TRANSACTOR) private readonly transactor: Transactor,
    @Inject(ACCOUNT_STATUS) private readonly accounts: AccountStatus,
    @Inject(SOCIAL_RECHECK) private readonly social: SocialRecheck,
    @Inject(REWARD_CHAIN) private readonly chain: RewardChain,
    private readonly catalog: CampaignCatalog,
    private readonly claims: Claims,
  ) {}

  async winners(campaignId: number): Promise<WinnersResponse> {
    let all = await this.entitlements.forCampaign(campaignId);
    if (await this.claims.sync(all)) all = await this.entitlements.forCampaign(campaignId);
    return {
      winners: all.map((e) => ({
        userId: e.userId, address: e.address, slotNo: e.slotNo, amount: toTokens(e.amountUnits), status: e.status,
        social: e.socialStatus, claimed: e.claimedAt !== null, inPayout: e.inPayout, claimTx: e.claimTx,
      })),
    };
  }

  /**
   * Freezes the payable winners and the total. Repeatable until funded; after that winners can claim and the list
   * cannot change.
   *
   * Right before, each winner is checked again: a banned account is left out, and a winner whose reward steps no
   * longer pass (left the channel after verifying) is marked failed and left out. If Telegram or X cannot answer,
   * nothing is prepared: better wait than pay on a guess.
   */
  async prepare(campaignId: number): Promise<PayoutView> {
    const { treasury, mint } = this.chain.info();
    if (!treasury) throw new DomainError('unavailable', 'treasury_not_configured');
    const winners = (await this.entitlements.forCampaign(campaignId)).filter(isPayable);
    for (const e of winners) {
      if (e.socialStatus !== 'verified') continue;
      const verdict = await this.social.recheck(campaignId, e.userId);
      if (verdict === 'unavailable') throw new DomainError('unavailable', 'social_check_unavailable');
      if (verdict === 'failed') await this.entitlements.setSocialStatus(campaignId, e.userId, 'failed');
    }
    await this.transactor.run(async () => {
      const campaign = await this.catalog.get(campaignId);
      if (!campaign) throw new DomainError('not_found', 'campaign_not_found');
      if (campaign.status !== 'closed') throw new DomainError('conflict', 'campaign_not_closed');
      const existing = await this.distributions.find(campaignId);
      if (existing && existing.status !== 'prepared') throw new DomainError('conflict', 'payout_funded');
      if (!campaign.claimDeadline) throw new DomainError('invalid', 'claim_deadline_missing');

      const payable = [];
      for (const e of (await this.entitlements.forCampaign(campaignId)).filter(isPayable)) {
        if (await this.accounts.isActive(e.userId)) payable.push(e);
      }
      if (payable.length === 0) throw new DomainError('invalid', 'no_payable_winners');
      await this.entitlements.setPayout(campaignId, payable.map((e) => e.id));
      await this.distributions.upsertPrepared({
        campaignId, mint, treasury, totalUnits: payable.reduce((s, e) => s + e.amountUnits, 0n), deadline: campaign.claimDeadline,
      });
    });
    return this.view(campaignId);
  }

  /**
   * The admin says the treasury holds the money. Believed only after reading the treasury's balance of the reward
   * mint on chain: it must cover what every funded distribution still owes plus this one, so two campaigns cannot
   * count the same funds. Funding checks run one at a time.
   */
  async checkFunding(campaignId: number): Promise<PayoutView> {
    await this.transactor.run(async () => {
      await this.distributions.lockFunding();
      const d = await this.distributions.find(campaignId);
      if (!d) throw new DomainError('conflict', 'payout_not_prepared');
      if (d.status !== 'prepared') throw new DomainError('conflict', 'payout_funded');
      const { treasury, mint } = this.chain.info();
      if (!treasury) throw new DomainError('unavailable', 'treasury_not_configured');
      if (treasury !== d.treasury || mint !== d.mint) throw new DomainError('conflict', 'treasury_changed');
      let balance: bigint;
      try {
        balance = await this.chain.treasuryBalance();
      } catch (error) {
        this.log.warn(`treasury balance: ${error instanceof Error ? error.message : String(error)}`);
        throw new DomainError('unavailable', 'chain_unavailable');
      }
      const required = (await this.distributions.outstandingFundedUnits()) + d.totalUnits;
      if (balance < required) {
        throw new DomainError('conflict', 'treasury_underfunded', {
          balance: toTokens(balance), required: toTokens(required), missing: toTokens(required - balance),
        });
      }
      await this.distributions.markFunded(campaignId, this.clock.now());
    });
    return this.view(campaignId);
  }

  async view(campaignId: number): Promise<PayoutView> {
    const [d, all] = await Promise.all([this.distributions.find(campaignId), this.entitlements.forCampaign(campaignId)]);
    const won = all.filter((e) => e.status === 'won');
    const payable = won.filter(isPayable);
    const info = this.chain.info();
    const inPayout = all.filter((e) => e.inPayout && e.status === 'won');
    const claimed = inPayout.filter((e) => e.claimedAt);
    // the balance is shown so the admin knows how much is still to send; the page works without it
    let balance: bigint | null = null;
    if (info.treasury) {
      try {
        balance = await this.chain.treasuryBalance();
      } catch {
        balance = null;
      }
    }
    const outstanding = await this.distributions.outstandingFundedUnits();
    const required = d?.status === 'prepared' ? outstanding + d.totalUnits : outstanding;
    const total = amount(d ? d.totalUnits : null);
    const bal = amount(balance);
    const req = amount(required);
    return {
      status: d?.status ?? 'none',
      cluster: info.cluster as PayoutView['cluster'],
      mint: d?.mint || info.mint,
      treasury: d?.treasury || info.treasury,
      totalUnits: total.units, total: total.tokens,
      winners: d ? inPayout.length : payable.length,
      excluded: won.length - (d ? inPayout.length : payable.length),
      claimed: claimed.length,
      claimedUnits: claimed.reduce((s, e) => s + e.amountUnits, 0n).toString(),
      balanceUnits: bal.units, balance: bal.tokens,
      requiredUnits: req.units, required: req.tokens,
      fundedAt: d?.fundedAt?.toISOString() ?? null,
    };
  }
}
