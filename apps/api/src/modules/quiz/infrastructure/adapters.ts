import { randomInt } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { isSolanaAddress } from '@finscope/chain';
import { AccountMergeSupport } from '../../identity/index.js';
import { MarketService } from '../../market/index.js';
import { WalletDirectory } from '../../wallets/index.js';
import type { HoldingSnapshot, Randomness } from '../domain/participation.js';
import type { Holdings, WinnerChecks } from '../ports/collaborators.js';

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

/** Proven wallets from the wallets module, valued through the market module (Solana mainnet + CoinGecko). */
@Injectable()
export class MarketHoldings implements Holdings {
  constructor(
    private readonly wallets: WalletDirectory,
    private readonly market: MarketService,
  ) {}

  async solanaWallets(userId: number): Promise<string[]> {
    return (await this.wallets.addressesOf(userId)).filter((a) => isSolanaAddress(a));
  }

  value(wallets: string[], mint: string): Promise<HoldingSnapshot> {
    return this.market.valueHolding(wallets, mint);
  }
}
