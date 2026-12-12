export type Report = Record<string, unknown>;

/** Read-only reporting over the product's data, for the admin panel. */
export interface InsightsReader {
  platform(): Promise<Report>;
  campaign(id: number): Promise<Report | null>;
  users(query: string, page: number): Promise<Report>;
  setStatus(userId: number, status: 'active' | 'banned'): Promise<void>;
  walletOwners(): Promise<{ userId: number; addresses: string[]; email: string | null; nickname: string | null }[]>;
}

export const INSIGHTS_READER = Symbol('InsightsReader');
