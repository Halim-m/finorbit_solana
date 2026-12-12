import { randomInt } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { AccountMergeSupport } from '../../identity/index.js';
import { WalletDirectory } from '../../wallets/index.js';
import type { Randomness } from '../domain/participation.js';
import type { WinnerChecks } from '../ports/collaborators.js';

@Injectable()
export class CryptoRandomness implements Randomness {
  int(max: number): number {
    return randomInt(max);
  }
}

@Injectable()
export class AccountWinnerChecks implements WinnerChecks {
  constructor(
    private readonly accounts: AccountMergeSupport,
    private readonly wallets: WalletDirectory,
  ) {}

  async canWin(userId: number): Promise<boolean> {
    return (await this.accounts.isActive(userId)) && (await this.wallets.payoutAddressOf(userId)) !== null;
  }
}
