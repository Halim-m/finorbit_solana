import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { StandardMerkleTree } from '@openzeppelin/merkle-tree';
import { buildPayoutTree, payoutProofs, rewardToUnits, totalOf, type Payout } from './merkle.js';

const FIXTURE = fileURLToPath(new URL('../../../contracts/test/fixtures/payout-tree.json', import.meta.url));

// fixed addresses and amounts: the Solidity tests claim with the proofs this produces
const payouts: Payout[] = Array.from({ length: 7 }, (_, i) => ({
  address: `0x${(i + 1).toString(16).padStart(40, '0')}` as `0x${string}`,
  amount: rewardToUnits(['10', '10', '25.5', '25.5', '25.5', '100', '0.000001'][i]!),
}));

describe('payout tree', () => {
  const tree = buildPayoutTree(42n, payouts);

  it('verifies every proof against the root', () => {
    for (const p of payoutProofs(tree)) {
      expect(StandardMerkleTree.verify(tree.root, ['uint256', 'address', 'uint256'], [42n, p.account, p.amount], p.proof)).toBe(true);
    }
  });

  it('binds a leaf to its distribution id, account and amount', () => {
    const first = payoutProofs(tree)[0]!;
    const types = ['uint256', 'address', 'uint256'];
    expect(StandardMerkleTree.verify(tree.root, types, [43n, first.account, first.amount], first.proof)).toBe(false);
    expect(StandardMerkleTree.verify(tree.root, types, [42n, first.account, first.amount + 1n], first.proof)).toBe(false);
  });

  it('refuses duplicates and empty or non-positive payouts', () => {
    expect(() => buildPayoutTree(1n, [payouts[0]!, payouts[0]!])).toThrow('duplicate');
    expect(() => buildPayoutTree(1n, [])).toThrow('no payouts');
    expect(() => buildPayoutTree(1n, [{ ...payouts[0]!, amount: 0n }])).toThrow('non-positive');
  });

  it('writes money as exact base units', () => {
    expect(rewardToUnits('25.5')).toBe(25_500_000_000_000_000_000n);
    expect(rewardToUnits('0.000001')).toBe(1_000_000_000_000n);
    expect(() => rewardToUnits('1e18')).toThrow('invalid reward');
    expect(() => rewardToUnits('0.1234567')).toThrow('invalid reward');
  });

  it('matches the fixture the Solidity tests use', () => {
    const generated = {
      id: '42',
      root: tree.root,
      total: totalOf(payouts).toString(),
      entries: payoutProofs(tree).map((p) => ({ account: p.account, amount: p.amount.toString(), proof: p.proof })),
    };
    const text = `${JSON.stringify(generated, null, 2)}\n`;
    if (process.env['UPDATE_FIXTURES']) writeFileSync(FIXTURE, text);
    expect(readFileSync(FIXTURE, 'utf8')).toBe(text);
  });
});
