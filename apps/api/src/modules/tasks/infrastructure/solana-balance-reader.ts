import { Injectable } from '@nestjs/common';
import { MarketService } from '../../market/index.js';
import type { BalanceReader } from '../ports/task-ports.js';

/** A wallet's SPL balance of a mint on Solana mainnet (SOLANA_DATA_RPC_URL), through the market module. */
@Injectable()
export class SolanaBalanceReader implements BalanceReader {
  constructor(private readonly market: MarketService) {}

  async balanceOf(mint: string, owner: string) {
    const { units, decimals } = await this.market.balanceOf([owner], mint);
    return { amount: units, decimals };
  }
}
