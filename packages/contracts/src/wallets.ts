import { z } from 'zod';

/** A Solana wallet address: base58, case-sensitive (never lowercase it). The server also checks it is on the curve. */
export const SolanaAddress = z.string().trim().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/);
/** The 64-byte ed25519 signature the wallet returns, base58 (86-88 chars) or base64 (88 chars) encoded. */
export const WalletSignature = z.string().trim().min(64).max(128).regex(/^[A-Za-z0-9+/]+={0,2}$/);
const Address = SolanaAddress;

export const NonceBody = z.object({ address: Address, captchaToken: z.string().max(4096).optional() });
export const NonceResponse = z.object({
  nonce: z.string(),
  message: z.string(),
  expiresAt: z.string(),
});
export const VerifyBody = z.object({
  nonce: z.string().min(8).max(64),
  signature: WalletSignature,
});
export const PayoutBody = z.object({ address: Address });

export const WalletEntry = z.object({
  address: z.string(),
  verifiedAt: z.string(),
  payout: z.boolean(),
});
export const WalletList = z.object({ wallets: z.array(WalletEntry) });
export type WalletList = z.infer<typeof WalletList>;

export type NonceResponse = z.infer<typeof NonceResponse>;
