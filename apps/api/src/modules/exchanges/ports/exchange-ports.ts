import type { ExchangeName } from '@finscope/contracts';
import type { TradeDay } from '../domain/trade-days.js';

export interface Credentials { apiKey: string; apiSecret: string; passphrase?: string | undefined }
/** What a sync imports: totals for the person's own view, and the daily breakdown the analysis reads. */
export interface Summary { tradeCount: number; volumeUsd365d: number; assets: number; days: TradeDay[] }
export type Verdict = { ok: true } | { ok: false; reason: 'invalid_key' | 'not_read_only' };

/** One exchange's read-only API. Adding an exchange means adding an adapter. */
export interface ExchangeApi {
  verify(credentials: Credentials): Promise<Verdict>;
  summarize(credentials: Credentials): Promise<Summary>;
}
export interface ExchangeApis {
  supported(): ExchangeName[];
  forExchange(name: ExchangeName): ExchangeApi | null;
}

export interface SecretBox {
  configured(): boolean;
  seal(plain: string): string;
  open(sealed: string): string;
  /** A keyed fingerprint of an API key: the same key on two accounts is recognised without storing it in clear. */
  fingerprint(exchange: string, apiKey: string): string;
}

export interface StoredConnection {
  userId: number;
  exchange: ExchangeName;
  keyHint: string;
  sealedKey: string;
  sealedSecret: string;
  sealedPassphrase: string | null;
  keyFingerprint: string | null;
  status: 'connected' | 'error';
  lastSyncAt: Date | null;
  tradeCount: number | null;
  volumeUsd365d: number | null;
  assets: number | null;
}

export interface ExchangeRepository {
  list(userId: number): Promise<StoredConnection[]>;
  find(userId: number, exchange: ExchangeName): Promise<StoredConnection | null>;
  upsert(c: Omit<StoredConnection, 'status' | 'lastSyncAt' | 'tradeCount' | 'volumeUsd365d' | 'assets'>): Promise<void>;
  /** The account this key is connected to on this exchange, if any. */
  fingerprintOwner(exchange: ExchangeName, fingerprint: string): Promise<number | null>;
  setFingerprint(userId: number, exchange: ExchangeName, fingerprint: string): Promise<void>;
  /** Stores the totals and replaces the trade days of this connection. */
  saveSummary(userId: number, exchange: ExchangeName, s: Summary): Promise<void>;
  markError(userId: number, exchange: ExchangeName): Promise<void>;
  remove(userId: number, exchange: ExchangeName): Promise<void>;
  deleteForUser(userId: number): Promise<void>;
  /** Merging accounts: what the old account holds becomes the keeper's. */
  moveAccount(fromUserId: number, intoUserId: number): Promise<void>;
  stats(): Promise<{ userId: number; exchange: ExchangeName; tradeCount: number; volumeUsd365d: number; assets: number; syncedAt: Date }[]>;
  /** every stored trade day, for the analysis */
  tradeDays(): Promise<(TradeDay & { userId: number; exchange: ExchangeName })[]>;
}

export const EXCHANGE_REPOSITORY = Symbol('ExchangeRepository');
export const EXCHANGE_APIS = Symbol('ExchangeApis');
export const SECRET_BOX = Symbol('SecretBox');
