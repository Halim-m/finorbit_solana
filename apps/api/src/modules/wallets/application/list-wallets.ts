import { Inject, Injectable } from '@nestjs/common';
import type { WalletList } from '@finscope/contracts';
import { displayAddress } from '../domain/wallet.js';
import { WALLET_REPOSITORY, type WalletRepository } from '../ports/wallet-repository.js';

@Injectable()
export class ListWallets {
  constructor(@Inject(WALLET_REPOSITORY) private readonly wallets: WalletRepository) {}

  async execute(userId: number): Promise<WalletList> {
    const proofs = await this.wallets.listProofs(userId);
    return {
      wallets: proofs.map((p) => ({
        address: displayAddress(p.address),
        verifiedAt: p.verifiedAt.toISOString(),
        payout: p.payout,
      })),
    };
  }
}
