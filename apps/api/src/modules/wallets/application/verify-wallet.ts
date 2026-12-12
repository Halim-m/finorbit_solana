import { Inject, Injectable } from '@nestjs/common';
import type { WalletList } from '@finscope/contracts';
import { CLOCK, type Clock } from '../../../shared/kernel/clock.js';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import { TRANSACTOR, type Transactor } from '../../../shared/kernel/transactor.js';
import { WALLET_REPOSITORY, type WalletRepository } from '../ports/wallet-repository.js';
import {
  WALLET_SIGNATURE_VERIFIER,
  type WalletSignatureVerifier,
} from '../ports/wallet-signature-verifier.js';
import { ListWallets } from './list-wallets.js';

@Injectable()
export class VerifyWallet {
  constructor(
    @Inject(WALLET_REPOSITORY) private readonly wallets: WalletRepository,
    @Inject(WALLET_SIGNATURE_VERIFIER) private readonly signatures: WalletSignatureVerifier,
    @Inject(TRANSACTOR) private readonly transactor: Transactor,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly listWallets: ListWallets,
  ) {}

  async execute(userId: number, nonce: string, signature: string): Promise<WalletList> {
    // a wrong signature must still spend the nonce, so that part commits before the error is thrown
    const outcome = await this.transactor.run(() => this.verify(userId, nonce, signature));
    if (outcome === 'mismatch') throw new DomainError('invalid', 'signature_mismatch');
    return this.listWallets.execute(userId);
  }

  private async verify(userId: number, nonce: string, signature: string): Promise<'ok' | 'mismatch'> {
    const now = this.clock.now();
    const challenge = await this.wallets.findNonceForUpdate(nonce, userId);
    if (!challenge || challenge.usedAt || challenge.expiresAt <= now) {
      throw new DomainError('invalid', 'nonce_invalid');
    }
    await this.wallets.markNonceUsed(nonce, now);

    const proven = await this.signatures.verify({
      address: challenge.address,
      message: challenge.message,
      signature,
    });
    if (!proven) return 'mismatch';

    const walletId = await this.wallets.ensureWallet(challenge.address);
    const owner = await this.wallets.proofOwnerForUpdate(walletId);
    if (owner !== null && owner !== userId) throw new DomainError('conflict', 'wallet_taken');
    if (owner === null) {
      await this.wallets.insertProof({ walletId, userId, message: challenge.message, signature });
    }
    // the first proven wallet becomes the payout wallet until the person picks another
    if ((await this.wallets.getPayoutWalletId(userId)) === null) {
      await this.wallets.setPayoutWalletId(userId, walletId);
    }
    return 'ok';
  }
}
