import type { WalletProofView } from '../domain/wallet.js';

export interface StoredNonce {
  nonce: string;
  userId: number | null;
  address: string;
  message: string;
  expiresAt: Date;
  usedAt: Date | null;
}

export interface WalletRepository {
  insertNonce(nonce: StoredNonce): Promise<void>;
  findNonceForUpdate(nonce: string, userId: number | null): Promise<StoredNonce | null>;
  markNonceUsed(nonce: string, at: Date): Promise<void>;
  /** Creates the wallet row if needed and returns its id. */
  ensureWallet(address: string): Promise<number>;
  findWalletId(address: string): Promise<number | null>;
  /** Owner of the proof, locked; null when nobody proved this wallet yet. */
  proofOwnerForUpdate(walletId: number): Promise<number | null>;
  insertProof(proof: { walletId: number; userId: number; message: string; signature: string; source?: 'signature' | 'legacy' }): Promise<void>;
  deleteProof(userId: number, walletId: number): Promise<boolean>;
  listProofs(userId: number): Promise<WalletProofView[]>;
  hasProof(userId: number, walletId: number): Promise<boolean>;
  /** Current proof owner of each (lowercase) address; unproven addresses are left out. */
  ownersOf(addresses: string[]): Promise<Map<string, number>>;
  getPayoutWalletId(userId: number): Promise<number | null>;
  setPayoutWalletId(userId: number, walletId: number | null): Promise<void>;
  deleteAllForUser(userId: number): Promise<void>;
  /** Merging accounts: what the old account holds becomes the keeper's. */
  moveAccount(fromUserId: number, intoUserId: number): Promise<void>;
}

export const WALLET_REPOSITORY = Symbol('WalletRepository');
