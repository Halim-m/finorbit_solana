export interface SiweChallenge {
  message: string;
  nonce: string;
}

export interface WalletSignatureVerifier {
  /** The exact Sign In With Solana (CAIP-122) text the wallet must sign; the server writes it, the client never chooses it. */
  challenge(input: { address: string; nonce: string; issuedAt: Date; expiresAt: Date }): string;
  /** True when `signature` over `message` proves control of `address` (an ed25519 signature by the wallet key). */
  verify(input: { address: string; message: string; signature: string }): Promise<boolean>;
}

export const WALLET_SIGNATURE_VERIFIER = Symbol('WalletSignatureVerifier');
