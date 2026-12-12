import { formatUnits } from 'viem';

export const TOKEN_DECIMALS = 18;

/** "25.500000" (a reward as stored) → exact base units. Floating point never touches money. */
export function toUnits(reward: string): bigint {
  const [whole = '0', fraction = ''] = reward.split('.');
  return BigInt(whole) * 10n ** BigInt(TOKEN_DECIMALS) + BigInt(fraction.padEnd(TOKEN_DECIMALS, '0').slice(0, TOKEN_DECIMALS));
}

/** Base units → "25.5" (no trailing zeros). */
export function toTokens(units: bigint | string): string {
  return formatUnits(BigInt(units), TOKEN_DECIMALS);
}

/**
 * How someone without a nickname appears on a public board. Not part of their address: the claims are public on chain,
 * so a rank, an amount and a few address characters together would point at the winner's wallet.
 */
export const ANONYMOUS_LABEL = 'Anonim';

export type SocialStatus = 'not_required' | 'pending' | 'verified' | 'failed' | 'unavailable';
export type EntitlementStatus = 'won' | 'void';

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
  proof: string[] | null;
  claimedAt: Date | null;
}

/** Only winners whose social requirement is met (or absent) are paid. */
export const isPayable = (e: Pick<Entitlement, 'status' | 'socialStatus'>): boolean =>
  e.status === 'won' && (e.socialStatus === 'not_required' || e.socialStatus === 'verified');

export interface Distribution {
  campaignId: number;
  chainId: number;
  contract: string | null;
  token: string;
  root: string;
  totalUnits: bigint;
  deadline: Date;
  status: 'prepared' | 'funded';
  fundedTx: string | null;
}
