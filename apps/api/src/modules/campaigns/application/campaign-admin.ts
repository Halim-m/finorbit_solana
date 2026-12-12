import { Inject, Injectable, OnModuleInit, Optional } from '@nestjs/common';
import type { AdminCampaign, CampaignInput, EligibilityInput, FromCoinGeckoBody } from '@finscope/contracts';
import { CLOCK, type Clock } from '../../../shared/kernel/clock.js';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import { EVENT_BUS, type EventBus } from '../../../shared/kernel/events.js';
import { TRANSACTOR, type Transactor } from '../../../shared/kernel/transactor.js';
import { MarketService } from '../../market/index.js';
import { publishProblems, type Campaign } from '../domain/campaign.js';
import { CampaignCatalog } from './campaign-catalog.js';
import { CAMPAIGN_AUDIENCE, type CampaignAudience } from '../ports/audience.js';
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
    @Optional() @Inject(CAMPAIGN_AUDIENCE) private readonly segments: CampaignAudience | null = null,
  ) {}

  /** The segment engine (the analytics module provides it). */
  private audience(): CampaignAudience {
    if (!this.segments) throw new DomainError('unavailable', 'segments_unavailable');
    return this.segments;
  }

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
    const checked = this.checkRules(input);
    const savedId = await this.transactor.run(() => this.campaigns.saveDraft(id, checked));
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
    const bySegment = (c: Campaign | null) => c !== null && c.status === 'draft' && !c.isOnboarding && c.eligibility === 'segment';
    // the metrics the rules read are brought up to date first, outside the transaction (it may sync for a while)
    if (bySegment(await this.campaigns.findById(id))) await this.audience().refresh();
    const replaced = await this.transactor.run(async () => {
      const campaign = await this.campaigns.findById(id);
      if (!campaign) throw new DomainError('not_found', 'campaign_not_found');
      // a segment campaign's list is cut now: every app account goes into the first tier its rule matches
      if (bySegment(campaign) && campaign.tiers.length > 0 && campaign.tiers.every((t) => t.rule !== null)) {
        const entries = await this.audience().assign(campaign.tiers.map((t) => t.rule!));
        await this.campaigns.replaceEligibility(id, entries);
      }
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
    if (input.isOnboarding && input.eligibility === 'segment') throw new DomainError('invalid', 'onboarding_has_segment_rule');
    if (input.eligibility === 'segment') {
      const missing = input.tiers.findIndex((t) => !t.rule);
      if (missing >= 0) throw new DomainError('invalid', 'tier_rule_missing', { tier: missing });
    }
  }

  /** Tier rules checked against the segment catalog and stored as the engine normalises them. */
  private checkRules(input: CampaignInput): CampaignInput {
    if (!input.tiers.some((t) => t.rule)) return input;
    const audience = this.audience();
    return {
      ...input,
      tiers: input.tiers.map((t, tier) => {
        if (!t.rule) return t;
        try {
          return { ...t, rule: audience.checkRule(t.rule) as unknown as CampaignInput['tiers'][number]['rule'] };
        } catch (error) {
          if (error instanceof DomainError && error.code === 'rule_invalid') {
            throw new DomainError('invalid', 'rule_invalid', { tier, ...(error.details as object | undefined) });
          }
          throw error;
        }
      }),
    };
  }

  private async view(campaign: Campaign): Promise<AdminCampaign> {
    return {
      id: campaign.id,
      title: campaign.title,
      ...(campaign.blurb ? { blurb: campaign.blurb } : {}),
      ...(campaign.sponsor ? { sponsor: campaign.sponsor } : {}),
      isOnboarding: campaign.isOnboarding,
      audience: campaign.audience,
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
        ...(t.rule !== null ? { rule: t.rule as unknown as AdminCampaign['tiers'][number]['rule'] } : {}),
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
