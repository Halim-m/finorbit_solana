import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import type { AdminCampaign, CampaignInput, EligibilityInput, FromCoinGeckoBody } from '@finscope/contracts';
import { CLOCK, type Clock } from '../../../shared/kernel/clock.js';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import { EVENT_BUS, type EventBus } from '../../../shared/kernel/events.js';
import { TRANSACTOR, type Transactor } from '../../../shared/kernel/transactor.js';
import { MarketService } from '../../market/index.js';
import { publishProblems, type Campaign } from '../domain/campaign.js';
import { CampaignCatalog } from './campaign-catalog.js';
import { CAMPAIGN_REPOSITORY, WALLET_OWNERS, type CampaignRepository, type WalletOwners } from '../ports/campaign-repository.js';

@Injectable()
export class CampaignAdmin implements OnModuleInit {
  constructor(
    @Inject(CAMPAIGN_REPOSITORY) private readonly campaigns: CampaignRepository,
    @Inject(WALLET_OWNERS) private readonly owners: WalletOwners,
    @Inject(TRANSACTOR) private readonly transactor: Transactor,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(EVENT_BUS) private readonly events: EventBus,
    private readonly catalog: CampaignCatalog,
    private readonly market: MarketService,
  ) {}

  onModuleInit(): void {
    this.events.on('account.merged', ({ fromUserId, intoUserId }) => this.campaigns.moveAccount(fromUserId, intoUserId));
  }

  async list() {
    const rows = await this.campaigns.list();
    return {
      campaigns: rows.map((c) => ({ ...c, opensAt: c.opensAt?.toISOString() ?? null })),
    };
  }

  async get(id: number): Promise<AdminCampaign> {
    const campaign = await this.campaigns.findById(id);
    if (!campaign) throw new DomainError('not_found', 'campaign_not_found');
    return this.view(campaign);
  }

  async save(id: number, input: CampaignInput): Promise<AdminCampaign> {
    this.checkInput(input);
    const savedId = await this.transactor.run(() => this.campaigns.saveDraft(id, input));
    return this.get(savedId);
  }

  /** A new draft prefilled from CoinGecko: content, key facts and questions computed from its data. The admin reviews it. */
  previewFromCoinGecko(body: FromCoinGeckoBody): Promise<CampaignInput> {
    return this.market.draftInput(body);
  }

  async fromCoinGecko(body: FromCoinGeckoBody): Promise<AdminCampaign> {
    return this.save(0, await this.market.draftInput(body));
  }

  async setEligibility(id: number, input: EligibilityInput): Promise<AdminCampaign> {
    await this.transactor.run(() => this.campaigns.replaceEligibility(id, input.entries));
    return this.get(id);
  }

  /**
   * Freezes the list, opens the winner slots and locks the campaign, all or nothing. The list is frozen as
   * accounts: each listed wallet lets in the account that has proven it at this moment, and no one else ever.
   */
  async publish(id: number): Promise<AdminCampaign> {
    const replaced = await this.transactor.run(async () => {
      const campaign = await this.campaigns.findById(id);
      if (!campaign) throw new DomainError('not_found', 'campaign_not_found');
      const owners = await this.owners.ownersOf(await this.campaigns.eligibleAddresses(id));
      const accounts = new Set([...owners.values(), ...(await this.campaigns.namedAccounts(id))]).size;
      const problems = publishProblems(campaign, await this.campaigns.countEligibility(id), this.clock.now(), accounts);
      if (problems.length) throw new DomainError('invalid', 'cannot_publish', { problems });
      return this.campaigns.publish(id, this.clock.now(), owners);
    });
    this.catalog.invalidate(id);
    for (const old of replaced) this.catalog.invalidate(old);
    return this.get(id);
  }

  async close(id: number): Promise<AdminCampaign> {
    await this.campaigns.close(id);
    this.catalog.invalidate(id);
    return this.get(id);
  }

  private checkInput(input: CampaignInput): void {
    const bad = input.questions.findIndex((q) => q.correctIndex >= q.options.length);
    if (bad >= 0) throw new DomainError('invalid', 'correct_index_out_of_range', { question: bad });
    if (input.isOnboarding && input.tiers.length > 0) throw new DomainError('invalid', 'onboarding_has_tiers');
    if (input.isOnboarding && input.eligibility === 'holding') throw new DomainError('invalid', 'onboarding_has_holding_rule');
  }

  private async view(campaign: Campaign): Promise<AdminCampaign> {
    return {
      id: campaign.id,
      title: campaign.title,
      ...(campaign.blurb ? { blurb: campaign.blurb } : {}),
      ...(campaign.sponsor ? { sponsor: campaign.sponsor } : {}),
      isOnboarding: campaign.isOnboarding,
      ...(campaign.opensAt ? { opensAt: campaign.opensAt.toISOString() } : {}),
      ...(campaign.closesAt ? { closesAt: campaign.closesAt.toISOString() } : {}),
      ...(campaign.claimDeadline ? { claimDeadline: campaign.claimDeadline.toISOString() } : {}),
      penaltySeconds: campaign.penaltySeconds,
      ...(campaign.coverUrl ? { coverUrl: campaign.coverUrl } : {}),
      ...(campaign.videoUrl ? { videoUrl: campaign.videoUrl } : {}),
      ...(campaign.tokenAddress ? { tokenAddress: campaign.tokenAddress } : {}),
      eligibility: campaign.eligibility,
      tiers: campaign.tiers.map((t) => ({
        name: t.name, rewardPerUser: t.rewardPerUser, maxWinners: t.maxWinners, ...(t.minHoldingUsd !== null ? { minHoldingUsd: t.minHoldingUsd } : {}),
      })),
      content: campaign.content,
      questions: campaign.questions.map((q) => ({ prompt: q.prompt, options: q.options, correctIndex: q.correctIndex })),
      status: campaign.status,
      publishedAt: campaign.publishedAt?.toISOString() ?? null,
      eligibleCount: await this.campaigns.countEligibility(campaign.id),
      eligibleAccounts: campaign.status === 'draft' ? null : await this.campaigns.countEligibleAccounts(campaign.id),
    };
  }
}
