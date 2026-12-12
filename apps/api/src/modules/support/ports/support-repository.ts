import type { AdminSupportItem, SupportBody, SupportItem } from '@finscope/contracts';

export interface SupportRepository {
  create(userId: number, input: SupportBody): Promise<SupportItem>;
  countSince(userId: number, since: Date): Promise<number>;
  listForUser(userId: number): Promise<SupportItem[]>;
  adminList(status: string | undefined): Promise<AdminSupportItem[]>;
  find(id: number): Promise<{ userId: number } | null>;
  answer(id: number, status: string, reply: string | null): Promise<SupportItem>;
  deleteForUser(userId: number): Promise<void>;
  /** Merging accounts: what the old account holds becomes the keeper's. */
  moveAccount(fromUserId: number, intoUserId: number): Promise<void>;
}

export const SUPPORT_REPOSITORY = Symbol('SupportRepository');
