export type Report = Record<string, unknown>;

/** Read-only reporting over the product's data, for the admin panel. */
export interface InsightsReader {
  platform(): Promise<Report>;
  campaign(id: number): Promise<Report | null>;
  users(query: string, page: number): Promise<Report>;
  setStatus(userId: number, status: 'active' | 'banned'): Promise<void>;
  walletOwners(): Promise<{ userId: number; addresses: string[]; email: string | null; nickname: string | null }[]>;
  /** Every active account (the jury's console account left out) with its nickname and proven Solana wallets, none for some. */
  appAccounts(): Promise<{ userId: number; nickname: string | null; addresses: string[] }[]>;
}

export const INSIGHTS_READER = Symbol('InsightsReader');
