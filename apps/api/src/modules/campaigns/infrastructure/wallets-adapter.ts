import { Injectable } from '@nestjs/common';
import { WalletDirectory } from '../../wallets/index.js';
import type { WalletOwners } from '../ports/campaign-repository.js';

@Injectable()
export class WalletsOwnersAdapter implements WalletOwners {
  constructor(private readonly wallets: WalletDirectory) {}

  ownersOf(addresses: string[]): Promise<Map<string, number>> {
    return this.wallets.ownersOf(addresses);
  }
}
