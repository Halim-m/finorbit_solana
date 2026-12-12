import { Inject, Injectable, Logger } from '@nestjs/common';
import { ENV, type Env } from '../../../shared/config/env.js';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import type { TokenBalance } from '../domain/market.js';
import type { TokenBalances } from '../ports/market-ports.js';

const TIMEOUT_MS = 8_000;

interface ParsedTokenAccount {
  account?: { data?: { parsed?: { info?: { mint?: string; tokenAmount?: { amount?: string; decimals?: number } } } } };
}

/**
 * SPL balances over Solana JSON-RPC (SOLANA_DATA_RPC_URL, mainnet by default). `getTokenAccountsByOwner` filtered by
 * mint finds the owner's accounts under whichever program owns the mint, so SPL Token and Token-2022 both count.
 */
@Injectable()
export class SolanaTokenBalances implements TokenBalances {
  private readonly logger = new Logger('SolanaRpc');
  private nextId = 1;

  constructor(@Inject(ENV) private readonly env: Env) {}

  async balanceOf(owners: string[], mint: string): Promise<TokenBalance> {
    let units = 0n;
    let decimals: number | null = null;
    for (const owner of owners) {
      const accounts = await this.call<{ value: ParsedTokenAccount[] }>('getTokenAccountsByOwner', [
        owner, { mint }, { encoding: 'jsonParsed', commitment: 'confirmed' },
      ]);
      for (const account of accounts.value ?? []) {
        const info = account.account?.data?.parsed?.info;
        if (info?.mint !== mint || !info.tokenAmount?.amount) continue;
        units += BigInt(info.tokenAmount.amount);
        decimals = info.tokenAmount.decimals ?? decimals;
      }
    }
    return { units, decimals: decimals ?? (await this.mintDecimals(mint)) };
  }

  private async mintDecimals(mint: string): Promise<number> {
    const supply = await this.call<{ value?: { decimals?: number } }>('getTokenSupply', [mint]);
    if (typeof supply.value?.decimals !== 'number') throw new DomainError('unavailable', 'balance_unavailable');
    return supply.value.decimals;
  }

  private async call<T>(method: string, params: unknown[]): Promise<T> {
    let body: { result?: T; error?: { code?: number; message?: string } };
    try {
      const response = await fetch(this.env.SOLANA_DATA_RPC_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: this.nextId++, method, params }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!response.ok) throw new Error(`status ${response.status}`);
      body = (await response.json()) as typeof body;
    } catch (e) {
      this.logger.warn(`${method} failed: ${(e as Error).message}`);
      throw new DomainError('unavailable', 'balance_unavailable');
    }
    if (body.error || body.result === undefined) {
      this.logger.warn(`${method} error: ${body.error?.code ?? 'no result'}`);
      throw new DomainError('unavailable', 'balance_unavailable');
    }
    return body.result;
  }
}
