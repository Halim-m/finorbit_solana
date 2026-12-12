import { z } from 'zod';
import { WalletSignature } from './wallets.js';

/**
 * Bring another account of yours into this one. The proof is the other account's email code, or a signature
 * from its wallet (only for an account that signed in with wallets alone).
 */
export const MergeBody = z.discriminatedUnion('method', [
  z.object({ method: z.literal('email'), email: z.string().trim().email().max(254), code: z.string().regex(/^\d{6}$/) }),
  z.object({ method: z.literal('wallet'), nonce: z.string().min(8).max(64), signature: WalletSignature }),
]);
export type MergeBody = z.infer<typeof MergeBody>;
