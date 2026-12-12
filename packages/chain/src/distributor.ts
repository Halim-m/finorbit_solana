import { encodeFunctionData, getAddress, parseAbi, type Address, type Hex } from 'viem';

/** The parts of FinScopeDistributor the backend talks to. */
export const distributorAbi = parseAbi([
  'function create(uint256 id, address token, bytes32 root, uint256 total, uint64 deadline)',
  'function claim(uint256 id, address account, uint256 amount, bytes32[] proof)',
  'function distributions(uint256 id) view returns (address token, bytes32 root, uint256 total, uint256 claimed, uint64 deadline, bool closed)',
  'function hasClaimed(uint256 id, address account) view returns (bool)',
  'event DistributionCreated(uint256 indexed id, address indexed token, bytes32 root, uint256 total, uint64 deadline)',
  'event Claimed(uint256 indexed id, address indexed account, uint256 amount)',
]);

export const erc20Abi = parseAbi(['function approve(address spender, uint256 amount) returns (bool)']);

export interface SafeBatch {
  version: '1.0';
  chainId: string;
  createdAt: number;
  meta: { name: string; description: string };
  transactions: { to: Address; value: '0'; data: Hex }[];
}

/**
 * What the Safe owners sign to fund a distribution: approve the distributor for `total`, then create it.
 * The JSON is Safe's Transaction Builder import format, so the owners review and sign it in the Safe app.
 */
export function fundingBatch(input: {
  chainId: number;
  distributor: Address;
  token: Address;
  distributionId: bigint;
  root: Hex;
  total: bigint;
  deadline: number; // unix seconds
  name: string;
  now?: number;
}): SafeBatch {
  const distributor = getAddress(input.distributor);
  const token = getAddress(input.token);
  return {
    version: '1.0',
    chainId: String(input.chainId),
    createdAt: input.now ?? Date.now(),
    meta: { name: input.name, description: `Fund Finorbit distribution ${input.distributionId}` },
    transactions: [
      { to: token, value: '0', data: encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [distributor, input.total] }) },
      {
        to: distributor,
        value: '0',
        data: encodeFunctionData({
          abi: distributorAbi,
          functionName: 'create',
          args: [input.distributionId, token, input.root, input.total, BigInt(input.deadline)],
        }),
      },
    ],
  };
}
