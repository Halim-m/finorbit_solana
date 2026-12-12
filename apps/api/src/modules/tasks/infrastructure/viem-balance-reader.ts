import { Inject, Injectable } from '@nestjs/common';
import { createPublicClient, erc20Abi, http, type Address, type PublicClient } from 'viem';
import { ENV, type Env } from '../../../shared/config/env.js';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import type { BalanceReader } from '../ports/task-ports.js';

/** Reads a token balance over the one RPC the API is configured with (the chain people sign in on). */
@Injectable()
export class ViemBalanceReader implements BalanceReader {
  private readonly client: PublicClient | null;

  constructor(@Inject(ENV) private readonly env: Env) {
    this.client = env.RPC_URL ? createPublicClient({ transport: http(env.RPC_URL) }) : null;
  }

  async balanceOf(chainId: number, token: string, owner: string) {
    if (!this.client || chainId !== this.env.SIWE_CHAIN_ID) throw new DomainError('unavailable', 'chain_not_supported');
    const [amount, decimals] = await Promise.all([
      this.client.readContract({ address: token as Address, abi: erc20Abi, functionName: 'balanceOf', args: [owner as Address] }),
      this.client.readContract({ address: token as Address, abi: erc20Abi, functionName: 'decimals' }),
    ]);
    return { amount, decimals };
  }
}
