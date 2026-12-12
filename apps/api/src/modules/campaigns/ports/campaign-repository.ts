import type { CampaignInput, EligibilityEntry } from '@finscope/contracts';
import type { Campaign, Tier } from '../domain/campaign.js';

export interface TierSlotView {
  tierId: number;
  name: string;
  maxWinners: number;
  filled: number;
}

export interface CampaignRepository {
  /** Inserts a draft, or replaces an existing draft (locked); throws conflict 'campaign_locked' when it is no longer one. */
  saveDraft(id: number, input: CampaignInput): Promise<number>;
  findById(id: number): Promise<Campaign | null>;
  list(): Promise<Pick<Campaign, 'id' | 'title' | 'status' | 'isOnboarding' | 'opensAt'>[]>;
  /** Published or closed campaigns without their questions. */
  listLive(): Promise<Omit<Campaign, 'questions'>[]>;
  replaceEligibility(campaignId: number, entries: EligibilityEntry[]): Promise<void>;
  /** Entries on the list: wallets plus accounts named directly. */
  countEligibility(campaignId: number): Promise<number>;
  /** Accounts named directly (not through a wallet). */
  namedAccounts(campaignId: number): Promise<number[]>;
  /** Wallets on the list (base58, as given). */
  eligibleAddresses(campaignId: number): Promise<string[]>;
  /** Accounts frozen in at publish. */
  countEligibleAccounts(campaignId: number): Promise<number>;
  /** The accounts frozen in at publish. */
  eligibleAccounts(campaignId: number): Promise<number[]>;
  /** The tier this account was frozen into at publish; null when it is not on the list. */
  findEligibleTier(campaignId: number, userId: number): Promise<Tier | null>;
  /** Locks the campaign and freezes who may play: `owners` maps each listed wallet to the account proving it now. */
  /** Opens the draft. A new intro replaces the live one, which is closed: returns the ids it closed. */
  publish(campaignId: number, at: Date, owners: Map<string, number>): Promise<number[]>;
  /** Merging accounts: the old account's places become the keeper's. */
  moveAccount(fromUserId: number, intoUserId: number): Promise<void>;
  close(campaignId: number): Promise<void>;
  slots(campaignId: number): Promise<TierSlotView[]>;
  /** One conditional UPDATE: the new count when a place was free, null when the tier is full. */
  claimSlot(tierId: number): Promise<number | null>;
  /** A winner was removed and nobody could take the place yet: the next finisher in the tier gets it. */
  releaseSlot(tierId: number, slotNo: number): Promise<void>;
}

/** Who has proven which wallet; the wallets module answers it. */
export interface WalletOwners {
  ownersOf(addresses: string[]): Promise<Map<string, number>>;
}

export const WALLET_OWNERS = Symbol('WalletOwners');
export const CAMPAIGN_REPOSITORY = Symbol('CampaignRepository');
