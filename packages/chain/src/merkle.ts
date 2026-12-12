import { StandardMerkleTree } from '@openzeppelin/merkle-tree';
import { getAddress, parseUnits, type Address, type Hex } from 'viem';
import { USDT_DECIMALS } from './constants.js';

export interface Payout {
  address: Address;
  /** Token base units (18 decimals on BSC USDT). */
  amount: bigint;
}

const LEAF_TYPES = ['uint256', 'address', 'uint256'];

/** A reward written as "12.5" becomes exact base units; floating point never touches money. */
export function rewardToUnits(reward: string, decimals: number = USDT_DECIMALS): bigint {
  if (!/^\d{1,18}(\.\d{1,6})?$/.test(reward)) throw new Error(`invalid reward: ${reward}`);
  return parseUnits(reward, decimals);
}

/**
 * The tree the distributor contract verifies against. Leaves are (distribution id, account, amount),
 * hashed exactly as the contract does it (OpenZeppelin StandardMerkleTree).
 */
export function buildPayoutTree(distributionId: bigint, payouts: Payout[]) {
  if (payouts.length === 0) throw new Error('no payouts');
  const seen = new Set<string>();
  for (const { address, amount } of payouts) {
    const key = getAddress(address);
    if (seen.has(key)) throw new Error(`duplicate payout for ${key}`);
    if (amount <= 0n) throw new Error(`non-positive amount for ${key}`);
    seen.add(key);
  }
  return StandardMerkleTree.of(
    payouts.map((p) => [distributionId, getAddress(p.address), p.amount]),
    LEAF_TYPES,
  );
}

export interface PayoutProof {
  account: Address;
  amount: bigint;
  proof: Hex[];
}

export function payoutProofs(tree: ReturnType<typeof buildPayoutTree>): PayoutProof[] {
  const proofs: PayoutProof[] = [];
  for (const [index, value] of tree.entries()) {
    proofs.push({ account: value[1] as Address, amount: value[2] as bigint, proof: tree.getProof(index) as Hex[] });
  }
  return proofs;
}

export function totalOf(payouts: Payout[]): bigint {
  return payouts.reduce((sum, p) => sum + p.amount, 0n);
}
