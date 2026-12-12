import { Inject, Injectable } from '@nestjs/common';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import { EVENT_BUS, type EventBus } from '../../../shared/kernel/events.js';
import { TRANSACTOR, type Transactor } from '../../../shared/kernel/transactor.js';
import { normalizeAddress } from '../domain/wallet.js';
import { WALLET_REPOSITORY, type WalletRepository } from '../ports/wallet-repository.js';

@Injectable()
export class UnlinkWallet {
  constructor(
    @Inject(WALLET_REPOSITORY) private readonly wallets: WalletRepository,
    @Inject(TRANSACTOR) private readonly transactor: Transactor,
    @Inject(EVENT_BUS) private readonly events: EventBus,
  ) {}

  async execute(userId: number, rawAddress: string): Promise<void> {
    const address = normalizeAddress(rawAddress);
    await this.transactor.run(async () => {
      const walletId = await this.wallets.findWalletId(address);
      if (walletId === null || !(await this.wallets.deleteProof(userId, walletId))) {
        throw new DomainError('not_found', 'wallet_not_found');
      }
      if ((await this.wallets.getPayoutWalletId(userId)) === walletId) {
        // fall back to the oldest remaining proven wallet, if any
        const [next] = await this.wallets.listProofs(userId);
        await this.wallets.setPayoutWalletId(userId, next?.walletId ?? null);
      }
      await this.events.emit('wallet.unlinked', { userId, address });
    });
  }
}
