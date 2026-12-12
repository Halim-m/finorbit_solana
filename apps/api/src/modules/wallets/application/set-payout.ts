import { Inject, Injectable } from '@nestjs/common';
import type { WalletList } from '@finscope/contracts';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import { normalizeAddress } from '../domain/wallet.js';
import { WALLET_REPOSITORY, type WalletRepository } from '../ports/wallet-repository.js';
import { ListWallets } from './list-wallets.js';

@Injectable()
export class SetPayout {
  constructor(
    @Inject(WALLET_REPOSITORY) private readonly wallets: WalletRepository,
    private readonly listWallets: ListWallets,
  ) {}

  async execute(userId: number, rawAddress: string): Promise<WalletList> {
    const walletId = await this.wallets.findWalletId(normalizeAddress(rawAddress));
    // rewards only ever go to a wallet this account signed for
    if (walletId === null || !(await this.wallets.hasProof(userId, walletId))) {
      throw new DomainError('conflict', 'wallet_not_verified');
    }
    await this.wallets.setPayoutWalletId(userId, walletId);
    return this.listWallets.execute(userId);
  }
}
