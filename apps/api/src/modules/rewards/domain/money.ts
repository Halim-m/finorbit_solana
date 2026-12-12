import { fromBaseUnits, toBaseUnits, USDC_DECIMALS } from '@finscope/chain';

/** Rewards are paid in USDC on Solana: 6 decimals. */
export const TOKEN_DECIMALS = USDC_DECIMALS;

/**
 * "25.500000" (a reward as stored) → exact base units. Floating point never touches money. Tier rewards are stored
 * with at most 6 decimals (numeric(24, 6)); anything finer cannot be paid in USDC and is refused, never rounded away.
 */
export function toUnits(reward: string): bigint {
  const [, fraction = ''] = reward.trim().split('.');
  if (/[1-9]/.test(fraction.slice(TOKEN_DECIMALS))) throw new Error(`reward has more than ${TOKEN_DECIMALS} decimals: ${reward}`);
  return toBaseUnits(reward, TOKEN_DECIMALS);
}

/** Base units → "25.5" (no trailing zeros). */
export function toTokens(units: bigint | string): string {
  return fromBaseUnits(units, TOKEN_DECIMALS);
}

/**
 * How someone without a nickname appears on a public board. Not part of their address: the claims are public on chain,
 * so a rank, an amount and a few address characters together would point at the winner's wallet.
 */
export const ANONYMOUS_LABEL = 'Anonim';

export type SocialStatus = 'not_required' | 'pending' | 'verified' | 'failed' | 'unavailable';
export type EntitlementStatus = 'won' | 'void';

/** The one claim transaction handed out for an entitlement and not known to have landed. */
export interface IssuedClaim {
  /** The treasury's signature: identifies the transaction before the winner signs it. */
  signature: string;
  /** The treasury-signed transaction, base64: handed out again while it can still land. */
  transaction: string;
  /** After this block height the transaction can never land. */
  validHeight: number;
  issuedAt: Date;
  /** The transaction signature the app reported after sending; a hint, always checked on chain. */
  reported: string | null;
}

export interface Entitlement {
  id: number;
  campaignId: number;
  userId: number;
  tierId: number;
  slotNo: number;
  amountUnits: bigint;
  address: string;
  status: EntitlementStatus;
  socialStatus: SocialStatus;
  /** Frozen into the payout by the admin's prepare. */
  inPayout: boolean;
  claimedAt: Date | null;
  claimTx: string | null;
  issued: IssuedClaim | null;
}

/** Only winners whose social requirement is met (or absent) are paid. */
export const isPayable = (e: Pick<Entitlement, 'status' | 'socialStatus'>): boolean =>
  e.status === 'won' && (e.socialStatus === 'not_required' || e.socialStatus === 'verified');

/**
 * Whether a new claim transaction may replace the issued one: only once the chain is past the block height after which
 * the old one can never land (measured at finalized commitment, so every block it could have landed in is final and
 * the "did it land" answer that follows cannot change). Before that, the same transaction is handed out again.
 */
export const issuedClaimExpired = (issued: Pick<IssuedClaim, 'validHeight'>, finalizedHeight: number): boolean =>
  finalizedHeight > issued.validHeight;

/** prepared: winners frozen, waiting for the treasury to hold the money. legacy: a BSC distribution from before. */
export type DistributionStatus = 'prepared' | 'funded' | 'legacy';

export interface Distribution {
  campaignId: number;
  mint: string;
  treasury: string;
  totalUnits: bigint;
  deadline: Date;
  status: DistributionStatus;
  fundedAt: Date | null;
}
