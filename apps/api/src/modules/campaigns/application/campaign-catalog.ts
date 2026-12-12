import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../../shared/kernel/clock.js';
import type { Campaign, Tier } from '../domain/campaign.js';
import { CAMPAIGN_REPOSITORY, type CampaignRepository, type TierSlotView } from '../ports/campaign-repository.js';

const CACHE_MS = 10_000;

/** What other modules may ask the campaigns module; the only door into it. */
@Injectable()
export class CampaignCatalog {
  private readonly cache = new Map<number, { at: number; campaign: Campaign | null }>();

  constructor(
    @Inject(CAMPAIGN_REPOSITORY) private readonly campaigns: CampaignRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /**
   * A published or closed campaign with its questions. Questions cannot change after publishing
   * (a database trigger enforces it), so the only thing a short cache can go stale on is the status.
   */
  async get(id: number): Promise<Campaign | null> {
    const now = this.clock.now().getTime();
    const hit = this.cache.get(id);
    if (hit && now - hit.at < CACHE_MS) return hit.campaign;
    const found = await this.campaigns.findById(id);
    const campaign = found && found.status !== 'draft' ? found : null;
    // bounded: looking up made-up ids must not grow the process without end
    if (this.cache.size >= 1000) {
      for (const [key, value] of this.cache) if (now - value.at >= CACHE_MS || value.campaign === null) this.cache.delete(key);
      if (this.cache.size >= 1000) this.cache.clear();
    }
    this.cache.set(id, { at: now, campaign });
    return campaign;
  }

  /** Called when this process changes a campaign; other replicas catch up within the cache window. */
  invalidate(id: number): void {
    this.cache.delete(id);
  }

  async live(): Promise<Omit<Campaign, 'questions'>[]> {
    return this.campaigns.listLive();
  }

  /** The tier this account was frozen into when the campaign was published; null when it may not play. */
  eligibleTier(campaignId: number, userId: number): Promise<Tier | null> {
    return this.campaigns.findEligibleTier(campaignId, userId);
  }

  /** Every account frozen into the campaign at publish (the analytics' profile suggestions skip them). */
  eligibleAccounts(campaignId: number): Promise<number[]> {
    return this.campaigns.eligibleAccounts(campaignId);
  }

  claimSlot(tierId: number): Promise<number | null> {
    return this.campaigns.claimSlot(tierId);
  }

  releaseSlot(tierId: number, slotNo: number): Promise<void> {
    return this.campaigns.releaseSlot(tierId, slotNo);
  }

  slots(campaignId: number): Promise<TierSlotView[]> {
    return this.campaigns.slots(campaignId);
  }
}
