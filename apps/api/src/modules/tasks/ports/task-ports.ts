import type { AdminTask, TaskInput, TaskPayoutList, TaskView } from '@finscope/contracts';

export interface TaskRow {
  id: number;
  campaignId: number;
  tokenAddress: string;
  minAmount: string;
  holdDays: number;
  bonus: string;
  title: { tr: string; en: string };
  enabled: boolean;
}

export interface ProgressRow {
  taskId: number;
  userId: number;
  status: 'holding' | 'completed' | 'broken';
  address: string;
  startedAt: Date;
  lastCheckedAt: Date | null;
}

export interface TaskRepository {
  adminList(campaignId: number): Promise<AdminTask[]>;
  create(campaignId: number, input: TaskInput): Promise<AdminTask>;
  update(campaignId: number, id: number, input: TaskInput): Promise<AdminTask | null>;
  remove(campaignId: number, id: number): Promise<'removed' | 'in_use' | 'missing'>;
  find(campaignId: number, id: number): Promise<TaskRow | null>;
  forUser(userId: number): Promise<TaskView[]>;
  /** A winner of the campaign who will actually be paid (not removed, steps passed, account active). */
  wonCampaign(userId: number, campaignId: number): Promise<boolean>;
  /** Another person already holds (or held) for this task with this wallet. */
  addressInUse(taskId: number, address: string, userId: number): Promise<boolean>;
  provenAddresses(userId: number): Promise<string[]>;
  progress(taskId: number, userId: number): Promise<ProgressRow | null>;
  startProgress(taskId: number, userId: number, address: string): Promise<boolean>;
  settle(taskId: number, userId: number, status: 'holding' | 'completed' | 'broken'): Promise<void>;
  holding(limit: number): Promise<(ProgressRow & { task: TaskRow })[]>;
  payouts(): Promise<TaskPayoutList>;
  markPaid(taskId: number, userId: number, txHash: string): Promise<'paid' | 'already_paid' | 'missing'>;
  deleteForUser(userId: number): Promise<void>;
  /** Merging accounts: what the old account holds becomes the keeper's. */
  moveAccount(fromUserId: number, intoUserId: number): Promise<void>;
}

/** SPL token balances on Solana mainnet. */
export interface BalanceReader {
  balanceOf(mint: string, owner: string): Promise<{ amount: bigint; decimals: number }>;
}

export const TASK_REPOSITORY = Symbol('TaskRepository');
export const BALANCE_READER = Symbol('BalanceReader');
