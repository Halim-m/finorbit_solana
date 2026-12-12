import type { Chain } from 'viem';
import { bsc, bscTestnet } from 'viem/chains';

/** Chains rewards can run on. Which one is live comes from configuration, never from code. */
const CHAINS: Record<number, Chain> = {
  [bsc.id]: bsc,
  [bscTestnet.id]: bscTestnet,
};

export function chainById(id: number): Chain {
  const chain = CHAINS[id];
  if (!chain) throw new Error(`unsupported chain: ${id}`);
  return chain;
}


export { USDT_DECIMALS } from './constants.js';
export * from './distributor.js';
export * from './merkle.js';
