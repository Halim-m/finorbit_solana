import { Inject, Injectable } from '@nestjs/common';
import type { SessionResponse } from '@finscope/contracts';
import { CLOCK, type Clock } from '../../../shared/kernel/clock.js';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import { TRANSACTOR, type Transactor } from '../../../shared/kernel/transactor.js';
import { SignIn } from '../../identity/index.js';
import { WALLET_REPOSITORY, type WalletRepository } from '../ports/wallet-repository.js';
import {
  WALLET_SIGNATURE_VERIFIER,
  type WalletSignatureVerifier,
} from '../ports/wallet-signature-verifier.js';

/**
 * Sign in with a wallet alone. The wallet's owner is whoever proved it first: an existing proof signs that
 * account in, otherwise a new account is created together with the proof, in one transaction.
 */
@Injectable()
export class WalletSignIn {
  constructor(
    @Inject(WALLET_REPOSITORY) private readonly wallets: WalletRepository,
    @Inject(WALLET_SIGNATURE_VERIFIER) private readonly signatures: WalletSignatureVerifier,
    @Inject(TRANSACTOR) private readonly transactor: Transactor,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly signIn: SignIn,
  ) {}

  async execute(nonce: string, signature: string): Promise<SessionResponse> {
    // a wrong signature must still spend the nonce, so that part commits before the error is thrown
    const outcome = await this.transactor.run(() => this.run(nonce, signature));
    if (outcome === 'mismatch') throw new DomainError('invalid', 'signature_mismatch');
    return outcome;
  }

  private async run(nonce: string, signature: string): Promise<SessionResponse | 'mismatch'> {
    const now = this.clock.now();
    const challenge = await this.wallets.findNonceForUpdate(nonce, null);
    if (!challenge || challenge.usedAt || challenge.expiresAt <= now) throw new DomainError('invalid', 'nonce_invalid');
    await this.wallets.markNonceUsed(nonce, now);

    const proven = await this.signatures.verify({ address: challenge.address, message: challenge.message, signature });
    if (!proven) return 'mismatch';

    const walletId = await this.wallets.ensureWallet(challenge.address);
    const owner = await this.wallets.proofOwnerForUpdate(walletId);
    if (owner !== null) return this.signIn.signInAsUser(owner);

    const session = await this.signIn.signInWith({
      provider: 'wallet',
      subject: challenge.address,
      email: null,
      emailVerified: false,
      name: null,
    });
    await this.wallets.insertProof({ walletId, userId: session.user.id, message: challenge.message, signature });
    if ((await this.wallets.getPayoutWalletId(session.user.id)) === null) {
      await this.wallets.setPayoutWalletId(session.user.id, walletId);
    }
    return session;
  }
}
