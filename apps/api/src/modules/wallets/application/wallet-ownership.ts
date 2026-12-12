import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../../shared/kernel/clock.js';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import { TRANSACTOR, type Transactor } from '../../../shared/kernel/transactor.js';
import { WALLET_REPOSITORY, type WalletRepository } from '../ports/wallet-repository.js';
import { WALLET_SIGNATURE_VERIFIER, type WalletSignatureVerifier } from '../ports/wallet-signature-verifier.js';

/** Proves the caller controls a wallet (with a nonce issued to them) and says which account holds it, without linking it. */
@Injectable()
export class WalletOwnership {
  constructor(
    @Inject(WALLET_REPOSITORY) private readonly wallets: WalletRepository,
    @Inject(WALLET_SIGNATURE_VERIFIER) private readonly signatures: WalletSignatureVerifier,
    @Inject(TRANSACTOR) private readonly transactor: Transactor,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async proveOwner(callerId: number, nonce: string, signature: string): Promise<number | null> {
    // the nonce is spent even when the signature is wrong
    const challenge = await this.transactor.run(async () => {
      const found = await this.wallets.findNonceForUpdate(nonce, callerId);
      if (!found || found.usedAt || found.expiresAt <= this.clock.now()) throw new DomainError('invalid', 'nonce_invalid');
      await this.wallets.markNonceUsed(nonce, this.clock.now());
      return found;
    });
    if (!(await this.signatures.verify({ address: challenge.address, message: challenge.message, signature }))) {
      throw new DomainError('invalid', 'signature_mismatch');
    }
    const walletId = await this.wallets.findWalletId(challenge.address);
    return walletId === null ? null : this.wallets.proofOwnerForUpdate(walletId);
  }
}
