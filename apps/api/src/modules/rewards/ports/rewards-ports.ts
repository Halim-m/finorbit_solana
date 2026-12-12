import type { Distribution, Entitlement, IssuedClaim } from '../domain/money.js';

export interface EntitlementRepository {
  /** Idempotent: a person has one entitlement per campaign. */
  insertWin(input: Omit<Entitlement, 'id' | 'inPayout' | 'claimedAt' | 'claimTx' | 'issued'>): Promise<void>;
  /** Marks the entitlement void; throws conflict 'payout_locked' once a distribution exists. */
  voidFor(campaignId: number, userId: number): Promise<void>;
  forUser(userId: number): Promise<Entitlement[]>;
  find(campaignId: number, userId: number): Promise<Entitlement | null>;
  /** The same, row-locked until the surrounding transaction ends: one claim decision at a time per entitlement. */
  lockForClaim(campaignId: number, userId: number): Promise<Entitlement | null>;
  forCampaign(campaignId: number): Promise<Entitlement[]>;
  /** Winning entitlements of a campaign frozen to this payout address (exact, case-sensitive). */
  forAddress(campaignId: number, address: string): Promise<Entitlement[]>;
  /** Exactly these entitlements form the payout; every other one of the campaign is out of it. */
  setPayout(campaignId: number, ids: number[]): Promise<void>;
  setSocialStatus(campaignId: number, userId: number, status: Entitlement['socialStatus']): Promise<void>;
  /** The campaign's steps changed: winners not yet paid now need them (pending) or no longer do (not_required). */
  resetSocial(campaignId: number, required: boolean): Promise<void>;
  /** Merging accounts: what the old account holds becomes the keeper's. */
  moveAccount(fromUserId: number, intoUserId: number): Promise<void>;
  setIssued(id: number, issued: Omit<IssuedClaim, 'reported'>): Promise<void>;
  setReported(id: number, signature: string): Promise<void>;
  markClaimed(id: number, signature: string, at: Date): Promise<boolean>;
  leaderboard(limit: number): Promise<{ userId: number; address: string; totalUnits: bigint }[]>;
  totalFor(userId: number): Promise<bigint>;
  /** How many people have earned strictly more than `units`. */
  countAbove(units: bigint): Promise<number>;
}

export interface DistributionRepository {
  find(campaignId: number): Promise<Distribution | null>;
  upsertPrepared(d: Omit<Distribution, 'status' | 'fundedAt'>): Promise<void>;
  markFunded(campaignId: number, at: Date): Promise<void>;
  /** Serializes funding checks until the transaction ends, so two campaigns cannot count the same treasury balance. */
  lockFunding(): Promise<void>;
  /** What funded distributions still owe: the payout entitlements nobody has claimed yet. */
  outstandingFundedUnits(): Promise<bigint>;
}

/** Whether the account may still be paid (not banned, not deleted). */
export interface AccountStatus {
  isActive(userId: number): Promise<boolean>;
}

/** Does this winner still pass the campaign's reward steps, asked right now. */
export interface SocialRecheck {
  recheck(campaignId: number, userId: number): Promise<'ok' | 'failed' | 'unavailable'>;
}

/** What became of an issued claim transaction. */
export type ClaimOutcome =
  | { state: 'landed'; signature: string }
  /** processed with an error: that transaction can never succeed, a new one may be issued */
  | { state: 'failed' }
  | { state: 'unknown' };

/** The reward treasury on Solana. Every method may throw when the RPC cannot answer. */
export interface RewardChain {
  /** False when no treasury key is configured: claims are unavailable. */
  configured(): boolean;
  /** The treasury wallet, the reward mint and the cluster; the treasury is null while unconfigured. */
  info(): { cluster: string; mint: string; treasury: string | null };
  /** The treasury's balance of the reward mint, in base units (0 when its token account does not exist). */
  treasuryBalance(): Promise<bigint>;
  /** The current block height at finalized commitment. */
  finalizedHeight(): Promise<number>;
  /** A treasury-signed transfer of `amount` to `winner`, fee paid by the winner, with `memo`. */
  issueClaim(input: { winner: string; amount: bigint; memo: string }): Promise<{ transaction: string; treasurySignature: string; lastValidBlockHeight: number }>;
  /**
   * Whether the transaction identified by `treasurySignature` landed: through the reported transaction signature
   * when there is one, else by looking for `memo` in the history of the winner's token account.
   */
  claimOutcome(input: { winner: string; memo: string; treasurySignature: string; reported: string | null; since: Date }): Promise<ClaimOutcome>;
  /** Broadcasts a fully signed transaction (base64); returns its signature. */
  submit(transaction: string): Promise<string>;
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
export const REWARD_CHAIN = Symbol('RewardChain');
