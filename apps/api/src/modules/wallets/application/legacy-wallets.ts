import { Inject, Injectable } from '@nestjs/common';
import { TRANSACTOR, type Transactor } from '../../../shared/kernel/transactor.js';
import { isWalletAddress } from '@finscope/chain';
import { WALLET_REPOSITORY, type WalletRepository } from '../ports/wallet-repository.js';

export interface LegacyWalletResult {
  /** Linked now (on a dry run: would be). */
  linked: number;
  /** Already this account's. */
  already: number;
  /** Proven in the app by another account: that proof stands, the old system's claim does not. */
  taken: number;
}

/**
 * The old system's wallets come with their people: each becomes linked to the person's account as if proven,
 * so signing in with the wallet or with the email opens the same account. A wallet someone else has already
 * proven in the app is left alone.
 */
@Injectable()
export class LegacyWallets {
  constructor(
    @Inject(WALLET_REPOSITORY) private readonly wallets: WalletRepository,
    @Inject(TRANSACTOR) private readonly transactor: Transactor,
  ) {}

  /** A Solana wallet address (base58, on the curve); the old system's EVM addresses are refused. */
  static isAddress(address: string): boolean {
    return isWalletAddress(address);
  }

  /** `links` carry trimmed base58 addresses; `userId` null = an account a dry run would create. */
  link(links: { userId: number | null; address: string }[], dryRun: boolean): Promise<LegacyWalletResult> {
    return this.transactor.run(async () => {
      const result: LegacyWalletResult = { linked: 0, already: 0, taken: 0 };
      for (const { userId, address } of links) {
        const walletId = dryRun ? await this.wallets.findWalletId(address) : await this.wallets.ensureWallet(address);
        const owner = walletId === null ? null : await this.wallets.proofOwnerForUpdate(walletId);
        if (owner !== null && owner === userId) result.already += 1;
        else if (owner !== null) result.taken += 1;
        else {
          result.linked += 1;
          if (dryRun || userId === null || walletId === null) continue;
          await this.wallets.insertProof({ walletId, userId, message: '', signature: '', source: 'legacy' });
          if ((await this.wallets.getPayoutWalletId(userId)) === null) await this.wallets.setPayoutWalletId(userId, walletId);
        }
      }
      return result;
    });
  }
}
