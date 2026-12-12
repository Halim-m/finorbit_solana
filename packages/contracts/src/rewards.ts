import { z } from 'zod';
import { LocalizedText } from './campaigns.js';

/** Token amounts in base units (6 decimals: USDC on Solana), as decimal strings: JSON numbers cannot hold them. */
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
  // the claim transaction's signature once it landed (a Solscan link)
  claimTx: z.string().nullable().default(null),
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

const Cluster = z.enum(['mainnet-beta', 'devnet', 'testnet']);
const Base58 = z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,90}$/);

/**
 * A claim on Solana: a transaction the treasury has signed, moving the reward to the winner's token account, with the
 * winner's wallet (`account`) as fee payer. The wallet signs and sends it, then the app confirms. `issued` hands out
 * the same transaction until it can no longer land (`lastValidBlockHeight`); `claimed` means it landed.
 */
export const ClaimTransaction = z.object({
  status: z.enum(['issued', 'claimed']),
  campaignId: z.number().int(),
  account: z.string(), // the payout wallet: fee payer and recipient
  mint: z.string(),
  cluster: Cluster,
  amountUnits: Units,
  amount: z.string(),
  transaction: z.string().nullable(), // base64, treasury-signed; null once claimed
  lastValidBlockHeight: z.number().int().nullable(),
  claimTx: z.string().nullable(),
});
export type ClaimTransaction = z.infer<typeof ClaimTransaction>;

/** After the wallet signed: the signed transaction for the server to send, or the signature of the one the wallet sent. */
export const ClaimConfirmBody = z
  .object({
    signature: Base58.optional(),
    transaction: z.string().min(100).max(4000).regex(/^[A-Za-z0-9+/]+={0,2}$/).optional(),
  })
  .refine((b) => !!b.signature !== !!b.transaction, { message: 'signature or transaction' });
export type ClaimConfirmBody = z.infer<typeof ClaimConfirmBody>;

export const ClaimStatus = z.object({
  // pending: not seen on chain yet (ask again shortly); failed: it ran and failed, request a new transaction
  status: z.enum(['claimed', 'pending', 'failed']),
  claimTx: z.string().nullable(),
});
export type ClaimStatus = z.infer<typeof ClaimStatus>;

export const WinnerRow = z.object({
  userId: z.number().int(),
  address: z.string(),
  slotNo: z.number().int(),
  amount: z.string(),
  status: z.enum(['won', 'void']),
  social: z.enum(['not_required', 'pending', 'verified', 'failed', 'unavailable']),
  claimed: z.boolean(),
  inPayout: z.boolean(), // frozen into the payout by prepare
  claimTx: z.string().nullable(),
});
export const WinnersResponse = z.object({ winners: z.array(WinnerRow) });

/**
 * The payout of a campaign. To fund it the admin sends `required` of `mint` to the treasury wallet `treasury` (its
 * associated token account), then runs the funding check, which reads the balance on chain.
 */
export const PayoutView = z.object({
  status: z.enum(['none', 'prepared', 'funded', 'legacy']), // legacy: a BSC distribution from before Solana, closed
  cluster: Cluster,
  mint: z.string(),
  treasury: z.string().nullable(), // null while TREASURY_SECRET_KEY is unset
  totalUnits: Units.nullable(),
  total: z.string().nullable(),
  winners: z.number().int(),
  excluded: z.number().int(), // winners left out (social check not passed, banned)
  claimed: z.number().int(),
  claimedUnits: Units,
  balanceUnits: Units.nullable(), // the treasury's balance of the mint now; null when the chain did not answer
  balance: z.string().nullable(),
  // what the treasury must hold: everything funded payouts still owe, plus this one while it is only prepared
  requiredUnits: Units.nullable(),
  required: z.string().nullable(),
  fundedAt: z.string().nullable(),
});
export type PayoutView = z.infer<typeof PayoutView>;

export const DisqualifyBody = z.object({ userId: z.number().int(), reason: z.string().min(3).max(200) });

export type WinnersResponse = z.infer<typeof WinnersResponse>;

// ---------------------------------------------------------------- Solana Actions (Blinks), solana.com/docs/advanced/actions

const ActionLink = z.object({ type: z.literal('transaction'), label: z.string(), href: z.string() });
/** GET of an Action: what a Blink renders. */
export const ActionGetResponse = z.object({
  type: z.literal('action'),
  icon: z.string().url(),
  title: z.string(),
  description: z.string(),
  label: z.string(),
  disabled: z.boolean().optional(),
  links: z.object({ actions: z.array(ActionLink) }).optional(),
  error: z.object({ message: z.string() }).optional(),
});
export type ActionGetResponse = z.infer<typeof ActionGetResponse>;
/** POST of an Action: the wallet that opened the Blink. */
export const ActionPostBody = z.object({ account: z.string().min(32).max(44) });
export const ActionPostResponse = z.object({ type: z.literal('transaction'), transaction: z.string(), message: z.string().optional() });
export type ActionPostResponse = z.infer<typeof ActionPostResponse>;
/** /actions.json: which website paths map to which Action API paths. */
export const ActionsJson = z.object({ rules: z.array(z.object({ pathPattern: z.string(), apiPath: z.string() })) });
