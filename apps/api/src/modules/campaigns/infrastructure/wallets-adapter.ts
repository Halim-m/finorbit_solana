import { Injectable } from '@nestjs/common';
import { WalletDirectory } from '../../wallets/index.js';
import type { WalletOwners } from '../ports/campaign-repository.js';

@Injectable()
export class WalletsOwnersAdapter implements WalletOwners {
  constructor(private readonly wallets: WalletDirectory) {}

  /** Keyed by the addresses exactly as the list holds them, whatever casing the wallets module keys its answer by. */
  async ownersOf(addresses: string[]): Promise<Map<string, number>> {
    const found = await this.wallets.ownersOf(addresses);
    const owners = new Map<string, number>();
    for (const address of addresses) {
      const userId = found.get(address) ?? found.get(address.toLowerCase());
      if (userId !== undefined) owners.set(address, userId);
    }
    return owners;
  }
}
