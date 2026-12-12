import { decodeFunctionData } from 'viem';
import { describe, expect, it } from 'vitest';
import { distributorAbi, erc20Abi, fundingBatch } from './distributor.js';

const distributor = '0x1111111111111111111111111111111111111111';
const token = '0x55d398326f99059ff775485246999027b3197955';
const root = `0x${'ab'.repeat(32)}` as const;

describe('fundingBatch', () => {
  const batch = fundingBatch({ chainId: 97, distributor, token, distributionId: 42n, root, total: 196_500_001_000_000_000_000n, deadline: 1_800_000_000, name: 'Kampanya 42', now: 1 });

  it('approves the distributor for the total, then creates the distribution', () => {
    expect(batch.chainId).toBe('97');
    expect(batch.transactions).toHaveLength(2);
    const approve = decodeFunctionData({ abi: erc20Abi, data: batch.transactions[0]!.data });
    expect(approve.args).toEqual(['0x1111111111111111111111111111111111111111', 196_500_001_000_000_000_000n]);
    expect(batch.transactions[0]!.to).toBe('0x55d398326f99059fF775485246999027B3197955');
    const create = decodeFunctionData({ abi: distributorAbi, data: batch.transactions[1]!.data });
    expect(create.functionName).toBe('create');
    expect(create.args).toEqual([42n, '0x55d398326f99059fF775485246999027B3197955', root, 196_500_001_000_000_000_000n, 1_800_000_000n]);
  });
});
