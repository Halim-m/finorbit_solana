import { Inject, Injectable } from '@nestjs/common';
import { distributorAbi } from '@finscope/chain';
import { createPublicClient, http, type Hex, type PublicClient } from 'viem';
import { ENV, type Env } from '../../../shared/config/env.js';
import type { DistributionChain } from '../ports/rewards-ports.js';

/** Reads the distributor contract over REWARD_RPC_URL, which must point at REWARD_CHAIN_ID. */
@Injectable()
export class ViemDistributionChain implements DistributionChain {
  private readonly client: PublicClient | null;

  constructor(@Inject(ENV) private readonly env: Env) {
    this.client = env.REWARD_RPC_URL ? createPublicClient({ transport: http(env.REWARD_RPC_URL) }) : null;
  }

  configured(): boolean {
    return this.client !== null;
  }

  private async on(chainId: number): Promise<PublicClient> {
    if (!this.client) throw new Error('REWARD_RPC_URL is not set');
    // the node must be on the chain the payout is for, or every answer below is about some other contract
    if ((await this.client.getChainId()) !== chainId) throw new Error(`REWARD_RPC_URL is not chain ${chainId}`);
    return this.client;
  }

  async read({ chainId, contract, id }: { chainId: number; contract: string; id: bigint }) {
    const client = await this.on(chainId);
    const [token, root, total, , deadline] = await client.readContract({
      address: contract as Hex, abi: distributorAbi, functionName: 'distributions', args: [id],
    });
    if (/^0x0{40}$/i.test(token)) return null;
    return { token, root, total, deadline: Number(deadline) };
  }

  async claimed({ chainId, contract, id, account, sinceTx }: { chainId: number; contract: string; id: bigint; account: string; sinceTx: string | null }) {
    const client = await this.on(chainId);
    const done = await client.readContract({ address: contract as Hex, abi: distributorAbi, functionName: 'hasClaimed', args: [id, account as Hex] });
    if (!done) return { claimed: false, txHash: null };
    // the transaction is a nicety (a link in the panel): look from the funding block on, and do without it if the node refuses
    try {
      const fromBlock = sinceTx ? (await client.getTransactionReceipt({ hash: sinceTx as Hex })).blockNumber : undefined;
      const logs = await client.getContractEvents({ address: contract as Hex, abi: distributorAbi, eventName: 'Claimed', args: { id, account: account as Hex }, ...(fromBlock !== undefined ? { fromBlock } : {}) });
      return { claimed: true, txHash: logs[0]?.transactionHash ?? null };
    } catch {
      return { claimed: true, txHash: null };
    }
  }

  async succeeded(chainId: number, txHash: string): Promise<boolean> {
    const client = await this.on(chainId);
    try {
      return (await client.getTransactionReceipt({ hash: txHash as Hex })).status === 'success';
    } catch {
      return false; // not found (yet)
    }
  }
}
