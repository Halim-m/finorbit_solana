import type { Distribution, Entitlement } from '../domain/money.js';

export interface WinnerRowData extends Entitlement {
  claimTx: string | null;
}

export interface EntitlementRepository {
  /** Idempotent: a person has one entitlement per campaign. */
  insertWin(input: Omit<Entitlement, 'id' | 'proof' | 'claimedAt'>): Promise<void>;
  /** Marks the entitlement void; throws conflict 'payout_locked' once a distribution exists. */
  voidFor(campaignId: number, userId: number): Promise<void>;
  forUser(userId: number): Promise<Entitlement[]>;
  find(campaignId: number, userId: number): Promise<Entitlement | null>;
  forCampaign(campaignId: number): Promise<Entitlement[]>;
  setProofs(campaignId: number, proofs: { userId: number; proof: string[] }[]): Promise<void>;
  setSocialStatus(campaignId: number, userId: number, status: Entitlement['socialStatus']): Promise<void>;
  /** The campaign's steps changed: winners not yet paid now need them (pending) or no longer do (not_required). */
  resetSocial(campaignId: number, required: boolean): Promise<void>;
  /** Merging accounts: what the old account holds becomes the keeper's. */
  moveAccount(fromUserId: number, intoUserId: number): Promise<void>;
  markClaimed(campaignId: number, address: string, txHash: string | null, at: Date): Promise<boolean>;
  leaderboard(limit: number): Promise<{ userId: number; address: string; totalUnits: bigint }[]>;
  totalFor(userId: number): Promise<bigint>;
  /** How many people have earned strictly more than `units`. */
  countAbove(units: bigint): Promise<number>;
}

export interface DistributionRepository {
  find(campaignId: number): Promise<Distribution | null>;
  upsertPrepared(d: Omit<Distribution, 'status' | 'fundedTx'>): Promise<void>;
  markFunded(campaignId: number, txHash: string): Promise<void>;
}

/** Whether the account may still be paid (not banned, not deleted). */
export interface AccountStatus {
  isActive(userId: number): Promise<boolean>;
}

/** Does this winner still pass the campaign's reward steps, asked right now. */
export interface SocialRecheck {
  recheck(campaignId: number, userId: number): Promise<'ok' | 'failed' | 'unavailable'>;
}

/** What the distributor contract holds for a distribution, read from the chain; null when it does not exist. */
export interface DistributionChain {
  configured(): boolean;
  read(input: { chainId: number; contract: string; id: bigint }): Promise<{ token: string; root: string; total: bigint; deadline: number } | null>;
  /** True when the transaction is mined and succeeded. */
  succeeded(chainId: number, txHash: string): Promise<boolean>;
  /**
   * Whether the account has claimed from the distribution (the contract's own record), and the claim's transaction
   * when it can be found from `sinceTx` (the funding transaction) on.
   */
  claimed(input: { chainId: number; contract: string; id: bigint; account: string; sinceTx: string | null }): Promise<{ claimed: boolean; txHash: string | null }>;
}

/** Where a winner's reward is sent, frozen at the moment they win. */
export interface PayoutAddresses {
  payoutAddressOf(userId: number): Promise<string | null>;
}

export const ENTITLEMENT_REPOSITORY = Symbol('EntitlementRepository');
export const DISTRIBUTION_REPOSITORY = Symbol('DistributionRepository');
export const PAYOUT_ADDRESSES = Symbol('PayoutAddresses');
export const ACCOUNT_STATUS = Symbol('AccountStatus');
export const SOCIAL_RECHECK = Symbol('SocialRecheck');
export const DISTRIBUTION_CHAIN = Symbol('DistributionChain');
