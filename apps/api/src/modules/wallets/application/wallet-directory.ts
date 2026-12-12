import { Inject, Injectable } from '@nestjs/common';
import { WALLET_REPOSITORY, type WalletRepository } from '../ports/wallet-repository.js';

/** What other modules may ask the wallets module: which addresses an account has proven. */
@Injectable()
export class WalletDirectory {
  constructor(@Inject(WALLET_REPOSITORY) private readonly wallets: WalletRepository) {}

  async addressesOf(userId: number): Promise<string[]> {
    return (await this.wallets.listProofs(userId)).map((p) => p.address);
  }

  /** Where this person's rewards go: the chosen payout wallet, or their oldest proven one. Lowercase; null when none. */
  async payoutAddressOf(userId: number): Promise<string | null> {
    const proofs = await this.wallets.listProofs(userId);
    return (proofs.find((p) => p.payout) ?? proofs[0])?.address ?? null;
  }

  /** The account that has proven each address right now (lowercase keys); addresses nobody proved are absent. */
  ownersOf(addresses: string[]): Promise<Map<string, number>> {
    return this.wallets.ownersOf(addresses.map((a) => a.toLowerCase()));
  }
}
