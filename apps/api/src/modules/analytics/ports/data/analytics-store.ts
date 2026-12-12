import type { Candidate } from '../../domain/data/discovery.js';
import type { HoldingFact, PersonFacts, PnlFact, TokenFacts, TradeFact, TransferFact } from '../../domain/data/person-metrics.js';
import type { AppAccount } from './sources.js';

export interface SyncWallet {
  address: string;
  personId: number;
  kind: 'app' | 'tracked';
  syncedUntil: Date | null;
  firstSeenAt: Date | null;
}

export interface StoredTrade {
  id: string;
  at: Date;
  kind: 'buy' | 'sell';
  fromMint: string;
  toMint: string;
  fromAmount: string;
  toAmount: string;
  volumeUsd: number | null;
  protocol: string;
  pool: string | null;
  txHash: string;
}

export interface StoredTransfer {
  id: string;
  at: Date;
  direction: 'in' | 'out';
  mint: string;
  amount: string;
  counterparty: string | null;
  txHash: string;
}

export interface StoredPnl {
  mint: string;
  realizedUsd: number | null;
  unrealizedUsd: number | null;
  buys: number;
  sells: number;
  boughtUsd: number | null;
  soldUsd: number | null;
}

export interface StoredHolding {
  mint: string;
  amount: string;
  priceUsd: number | null;
  valueUsd: number | null;
  liquidityUsd: number | null;
}

/** What a wallet answer says about a token, kept until the tokens job knows better (never overwrites a known token). */
export interface TokenStub {
  mint: string;
  symbol: string;
  name: string;
  decimals: number | null;
  coinId?: string | null;
  /** from a balance: today's price and liquidity, so a token first seen in holdings is judged (spam or not) at once */
  priceUsd?: number | null;
  liquidityUsd?: number | null;
  isSpam?: boolean;
}

/** CoinGecko's onchain data of a token (the tokens job). Hand-edited fields are kept by the store. */
export interface TokenRefresh {
  mint: string;
  symbol: string;
  name: string;
  coinId: string | null;
  decimals: number | null;
  priceUsd: number | null;
  liquidityUsd: number | null;
  marketCapUsd: number | null;
  isSpam: boolean;
  isStable: boolean;
}

export interface PersonToMeasure {
  personId: number;
  kind: 'app' | 'tracked';
  walletCount: number;
  /** wallets not skipped as bots */
  liveWallets: number;
  firstSeenAt: Date | null;
}

/** The analytics tables as the jobs use them. Never another module's tables. */
export interface AnalyticsStore {
  // ---- people ----
  /** App accounts and their wallets mirrored: new accounts added, gone ones removed, wallets moved to their owner. */
  mirrorAppPeople(accounts: AppAccount[]): Promise<{ people: number; added: number; removed: number; wallets: number; walletsAdded: number; walletsRemoved: number; moved: number }>;
  /** Which of these addresses are already someone's wallet. */
  knownAddresses(addresses: string[]): Promise<Set<string>>;
  /** One tracked person per candidate (already known addresses skipped); how many were added. */
  addTracked(candidates: Candidate[]): Promise<number>;
  /** Tracked people with at least one wallet that is not a bot. */
  trackedPeopleCount(): Promise<number>;

  // ---- wallets (CoinGecko sync) ----
  walletsToSync(): Promise<SyncWallet[]>;
  saveWalletSync(wallet: SyncWallet, data: {
    trades: StoredTrade[]; transfers: StoredTransfer[]; pnl: StoredPnl[] | null; tokens: TokenStub[]; syncedUntil: Date; firstSeenAt: Date | null; at: Date;
  }): Promise<void>;
  markWallet(address: string, status: 'error' | 'skipped_bot', error: string | null, at: Date): Promise<void>;

  // ---- tokens ----
  /** Every mint seen in trades, transfers, holdings and PnL. */
  mintsSeen(): Promise<string[]>;
  refreshTokens(rows: TokenRefresh[], at: Date): Promise<void>;
  /** Non-spam tokens CoinGecko has not categorised yet (most liquid first), with their coin id. */
  tokensNeedingCategories(limit: number): Promise<{ mint: string; coinId: string | null }[]>;
  /** Raw CoinGecko names, our primary key and the GT score; the category is left alone when it was set by hand. */
  setCoinGeckoCategories(rows: { mint: string; categories: string[]; category: string | null; gtScore: number | null }[]): Promise<void>;
  /** Non-spam tokens still without a category that neither the AI nor a person has looked at. */
  tokensForAi(limit: number): Promise<{ mint: string; symbol: string; name: string; coinId: string | null }[]>;
  /** The AI's answers (null = none of ours): categorySource becomes 'ai'; hand-edited tokens are left alone. */
  setAiCategories(rows: { mint: string; category: string | null }[]): Promise<void>;
  /** Transfers still without a USD value get amount × the token's price (spam and unpriced tokens stay unvalued). */
  valueTransfers(): Promise<number>;

  // ---- holdings ----
  walletsToSnapshot(): Promise<{ address: string; personId: number }[]>;
  saveHoldings(day: string, wallet: { address: string; personId: number }, rows: StoredHolding[], tokens: TokenStub[]): Promise<void>;

  // ---- metrics ----
  peopleToMeasure(): Promise<PersonToMeasure[]>;
  tokenFacts(): Promise<Map<string, TokenFacts>>;
  personInputs(personId: number): Promise<{ trades: TradeFact[]; transfers: TransferFact[]; holdings: HoldingFact[]; pnl: PnlFact[] }>;
  writePersonFacts(personId: number, facts: PersonFacts, at: Date): Promise<void>;
  /** Daily facts and metrics of people who are gone or not measured (all-bot tracked wallets) are dropped. */
  dropUnmeasured(keep: number[]): Promise<number>;
}

export const ANALYTICS_STORE = Symbol('AnalyticsStore');
