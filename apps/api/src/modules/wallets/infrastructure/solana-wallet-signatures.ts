import { Inject, Injectable } from '@nestjs/common';
import { signInMessage, verifySignedMessage } from '@finscope/chain';
import { ENV, type Env } from '../../../shared/config/env.js';
import type { WalletSignatureVerifier } from '../ports/wallet-signature-verifier.js';

const STATEMENT =
  'Finorbit hesabına bu Solana cüzdanını bağlıyorum. / I am linking this Solana wallet to my Finorbit account.';

/** Sign In With Solana: the server writes the text, the wallet signs it with its ed25519 key. */
@Injectable()
export class SolanaWalletSignatures implements WalletSignatureVerifier {
  constructor(@Inject(ENV) private readonly env: Env) {}

  challenge(input: { address: string; nonce: string; issuedAt: Date; expiresAt: Date }): string {
    return signInMessage({
      domain: this.env.SIWE_DOMAIN,
      address: input.address,
      statement: STATEMENT,
      uri: `https://${this.env.SIWE_DOMAIN}`,
      nonce: input.nonce,
      cluster: this.env.SOLANA_CLUSTER,
      issuedAt: input.issuedAt,
      expirationTime: input.expiresAt,
    });
  }

  verify(input: { address: string; message: string; signature: string }): Promise<boolean> {
    return Promise.resolve(verifySignedMessage(input));
  }
}
