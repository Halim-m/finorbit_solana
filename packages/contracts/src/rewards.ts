import { z } from 'zod';
import { LocalizedText } from './campaigns.js';

/** Token amounts in base units (18 decimals on BSC USDT), as decimal strings: JSON numbers cannot hold them. */
const Units = z.string().regex(/^\d+$/);

export const EarningItem = z.object({
  campaignId: z.number().int(),
  title: LocalizedText,
  amountUnits: Units,
  amount: z.string(), // the same, as a decimal number of tokens
  status: z.enum(['pending', 'claimable', 'claimed', 'void']),
  claimDeadline: z.string().nullable(),
  // the reward steps (Telegram, X): a winner who has not finished them is left out of the payout
  social: z.enum(['not_required', 'pending', 'verified', 'failed', 'unavailable']).default('not_required'),
});
export const EarningsResponse = z.object({
  totalUnits: Units,
  total: z.string(),
  claimableUnits: Units,
  claimable: z.string(),
  items: z.array(EarningItem),
});
export type EarningsResponse = z.infer<typeof EarningsResponse>;

export const LeaderboardRow = z.object({ rank: z.number().int(), label: z.string(), earned: z.string() });
export const LeaderboardResponse = z.object({
  top: z.array(LeaderboardRow),
  me: z.object({ rank: z.number().int(), earned: z.string() }).nullable(),
});
export type LeaderboardResponse = z.infer<typeof LeaderboardResponse>;

/** Everything the app needs to call `claim` on the distributor from the winner's own wallet. */
export const ClaimResponse = z.object({
  chainId: z.number().int(),
  contract: z.string(),
  distributionId: z.string(),
  account: z.string(),
  amountUnits: Units,
  proof: z.array(z.string()),
  deadline: z.string(),
  claimed: z.boolean(),
});
export type ClaimResponse = z.infer<typeof ClaimResponse>;

export const WinnerRow = z.object({
  userId: z.number().int(),
  address: z.string(),
  slotNo: z.number().int(),
  amount: z.string(),
  status: z.enum(['won', 'void']),
  social: z.enum(['not_required', 'pending', 'verified', 'failed', 'unavailable']),
  claimed: z.boolean(),
});
export const WinnersResponse = z.object({ winners: z.array(WinnerRow) });

export const PayoutView = z.object({
  status: z.enum(['none', 'prepared', 'funded']),
  chainId: z.number().int().nullable(),
  contract: z.string().nullable(),
  token: z.string().nullable(),
  root: z.string().nullable(),
  totalUnits: z.string().nullable(),
  total: z.string().nullable(),
  winners: z.number().int(),
  excluded: z.number().int(), // winners left out because their social check has not passed
  safeBatch: z.unknown().nullable(),
});
export type PayoutView = z.infer<typeof PayoutView>;

export const FundedBody = z.object({ txHash: z.string().regex(/^0x[0-9a-fA-F]{64}$/) });
export const DisqualifyBody = z.object({ userId: z.number().int(), reason: z.string().min(3).max(200) });

export type WinnersResponse = z.infer<typeof WinnersResponse>;
