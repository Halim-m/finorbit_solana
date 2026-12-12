import { Inject, Injectable } from '@nestjs/common';
import {
  createPublicClient,
  http,
  recoverMessageAddress,
  type Hex,
  type PublicClient,
} from 'viem';
import { createSiweMessage } from 'viem/siwe';
import { ENV, type Env } from '../../../shared/config/env.js';
import { displayAddress } from '../domain/wallet.js';
import type { WalletSignatureVerifier } from '../ports/wallet-signature-verifier.js';

const STATEMENT =
  'Finorbit hesabına bu cüzdanı bağlıyorum. / I am linking this wallet to my Finorbit account.';

@Injectable()
export class ViemWalletSignatures implements WalletSignatureVerifier {
  private readonly client: PublicClient | null;

  constructor(@Inject(ENV) private readonly env: Env) {
    this.client = env.RPC_URL ? createPublicClient({ transport: http(env.RPC_URL) }) : null;
  }

  private chainChecked: Promise<boolean> | null = null;

  /** RPC_URL must serve SIWE_CHAIN_ID; asked once (a wrong setting stays wrong until restart). */
  private onSiweChain(): Promise<boolean> {
    this.chainChecked ??= this.client!.getChainId().then((id) => id === this.env.SIWE_CHAIN_ID, () => {
      this.chainChecked = null; // a network error is not an answer: ask again next time
      return false;
    });
    return this.chainChecked;
  }

  challenge(input: { address: string; nonce: string; issuedAt: Date; expiresAt: Date }): string {
    return createSiweMessage({
      address: displayAddress(input.address) as Hex,
      chainId: this.env.SIWE_CHAIN_ID,
      domain: this.env.SIWE_DOMAIN,
      uri: `https://${this.env.SIWE_DOMAIN}`,
      nonce: input.nonce,
      version: '1',
      statement: STATEMENT,
      issuedAt: input.issuedAt,
      expirationTime: input.expiresAt,
    });
  }

  async verify({ address, message, signature }: { address: string; message: string; signature: string }) {
    const hex = signature as Hex;
    try {
      const signer = await recoverMessageAddress({ message, signature: hex });
      if (signer.toLowerCase() === address.toLowerCase()) return true;
    } catch {
      // not a plain ECDSA signature; may still be a contract wallet's
    }
    if (!this.client) return false;
    try {
      // a contract wallet is asked on the chain the message names: the same address elsewhere may be someone else's
      if (!(await this.onSiweChain())) return false;
      return await this.client.verifyMessage({ address: displayAddress(address) as Hex, message, signature: hex });
    } catch {
      return false;
    }
  }
}
