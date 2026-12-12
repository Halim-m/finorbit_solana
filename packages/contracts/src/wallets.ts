import { z } from 'zod';

const Address = z.string().regex(/^0x[0-9a-fA-F]{40}$/);

export const NonceBody = z.object({ address: Address, captchaToken: z.string().max(4096).optional() });
export const NonceResponse = z.object({
  nonce: z.string(),
  message: z.string(),
  expiresAt: z.string(),
});
export const VerifyBody = z.object({
  nonce: z.string().min(8).max(64),
  signature: z.string().min(132).max(8192),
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
