import { z } from 'zod';
import { LocalizedText } from './campaigns.js';
import { SolanaAddress } from './wallets.js';

// as the columns store them: a minimum of up to 18 whole digits and 18 decimals, a bonus in the reward token's 6
const Amount = z.string().regex(/^\d{1,18}(\.\d{1,18})?$/);
const Bonus = z.string().regex(/^\d{1,18}(\.\d{1,6})?$/);

/** An extra reward after a campaign: hold at least `minAmount` of an SPL token (on Solana mainnet) for `holdDays` days. */
export const TaskInput = z.object({
  title: LocalizedText,
  body: LocalizedText,
  tokenAddress: SolanaAddress, // the token's mint
  minAmount: Amount, // whole tokens (the mint's decimals are read from the chain)
  holdDays: z.number().int().min(1).max(365),
  bonus: Bonus, // in the campaign's reward token
  enabled: z.boolean().default(true),
});
export type TaskInput = z.infer<typeof TaskInput>;

export const TaskStatus = z.enum(['available', 'holding', 'completed', 'broken']);

export const TaskView = z.object({
  id: z.number().int(),
  campaignId: z.number().int(),
  campaignTitle: LocalizedText,
  title: LocalizedText,
  body: LocalizedText,
  minAmount: z.string(),
  holdDays: z.number().int(),
  bonus: z.string(),
  status: TaskStatus,
  startedAt: z.string().nullable(),
  daysHeld: z.number().int(),
  lastCheckedAt: z.string().nullable(),
  paid: z.boolean(),
});
export type TaskView = z.infer<typeof TaskView>;
export const TaskList = z.object({ tasks: z.array(TaskView) });
export type TaskList = z.infer<typeof TaskList>;

export const AdminTask = z.object({
  id: z.number().int(),
  campaignId: z.number().int(),
  title: LocalizedText,
  body: LocalizedText,
  tokenAddress: z.string(),
  minAmount: z.string(),
  holdDays: z.number().int(),
  bonus: z.string(),
  enabled: z.boolean(),
  holding: z.number().int(),
  completed: z.number().int(),
  broken: z.number().int(),
});
export type AdminTask = z.infer<typeof AdminTask>;
export const AdminTaskList = z.object({ tasks: z.array(AdminTask) });
export type AdminTaskList = z.infer<typeof AdminTaskList>;

export const TaskCheckSummary = z.object({ checked: z.number().int(), completed: z.number().int(), broken: z.number().int(), failed: z.number().int() });
export type TaskCheckSummary = z.infer<typeof TaskCheckSummary>;

export const TaskPayout = z.object({
  taskId: z.number().int(),
  userId: z.number().int(),
  title: LocalizedText,
  address: z.string(),
  bonus: z.string(),
  completedAt: z.string(),
  paidTx: z.string().nullable(),
});
export const TaskPayoutList = z.object({ payouts: z.array(TaskPayout) });
export type TaskPayoutList = z.infer<typeof TaskPayoutList>;
// the Solana transaction signature of the manual bonus transfer (base58)
export const TaskPaidBody = z.object({ txHash: z.string().trim().regex(/^[1-9A-HJ-NP-Za-km-z]{64,90}$/) });
export type TaskPaidBody = z.infer<typeof TaskPaidBody>;
