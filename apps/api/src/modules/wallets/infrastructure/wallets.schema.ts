import { bigint, bigserial, index, text, timestamp } from 'drizzle-orm/pg-core';
import { core } from '../../../shared/db/core.schema.js';

export const wallets = core.table('wallets', {
  id: bigserial({ mode: 'number' }).primaryKey(),
  address: text().notNull().unique(), // base58 Solana address, case kept
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

// user ids are plain numbers here: this module never reads another module's tables
export const walletNonces = core.table('wallet_nonces', {
  nonce: text().primaryKey(),
  // null = a nonce for signing in with the wallet itself, asked before any account exists
  userId: bigint({ mode: 'number' }),
  address: text().notNull(),
  message: text().notNull(),
  expiresAt: timestamp({ withTimezone: true }).notNull(),
  usedAt: timestamp({ withTimezone: true }),
});

/**
 * A wallet has at most one proof, so it belongs to at most one account. `source` is 'signature' when the account
 * signed for it in the app, 'legacy' when it came with the person from the old system (message and signature empty).
 */
export const walletProofs = core.table(
  'wallet_proofs',
  {
    walletId: bigint({ mode: 'number' }).primaryKey().references(() => wallets.id, { onDelete: 'cascade' }),
    userId: bigint({ mode: 'number' }).notNull(),
    message: text().notNull(),
    signature: text().notNull(),
    source: text().notNull().default('signature'), // signature | legacy
    verifiedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index().on(t.userId)],
);

export const payoutWallets = core.table('payout_wallets', {
  userId: bigint({ mode: 'number' }).primaryKey(),
  walletId: bigint({ mode: 'number' }).notNull().references(() => wallets.id, { onDelete: 'cascade' }),
});
