import type { AnalyticsOverview, DataPage, PersonDetail, PersonRow } from '@finscope/contracts';

export const DATA_TABLES = ['tokens', 'wallets', 'people', 'trades', 'transfers', 'holdings'] as const;
export type DataTable = (typeof DATA_TABLES)[number];

export interface ActivityRow {
  type: 'swap' | 'transfer';
  at: Date;
  wallet: string;
  txHash: string;
  valueUsd: number | null;
  protocol: string | null;
  fromMint: string | null;
  toMint: string | null;
  fromAmount: string | null;
  toAmount: string | null;
  fromSymbol: string | null;
  toSymbol: string | null;
  direction: string | null;
  mint: string | null;
  amount: string | null;
  symbol: string | null;
  counterparty: string | null;
}

/** What the console reads (overview, data browser, people detail). Read-only but for the hand edit of a token. */
export interface AnalyticsReader {
  overview(now: Date): Promise<AnalyticsOverview>;
  dataPage(name: DataTable, page: number, q: string | null): Promise<DataPage>;
  /** Hand correction of a token; false when the token is unknown. */
  patchToken(mint: string, patch: { category?: string | null; isSpam?: boolean }): Promise<boolean>;
  tokenPage(mint: string): Promise<DataPage>;
  person(id: number): Promise<Omit<PersonRow, 'values'> | null>;
  /** Everything of PersonDetail but the scores list (made from metrics by the caller). */
  personDetail(id: number, now: Date): Promise<Omit<PersonDetail, 'scores'> | null>;
  activity(id: number, page: number, type: 'swap' | 'transfer' | null): Promise<{ total: number; rows: ActivityRow[] }>;
}

export const ANALYTICS_READER = Symbol('AnalyticsReader');
