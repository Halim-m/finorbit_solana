import type { SolanaCluster } from './siws.js';

/** Circle's USDC mints. Devnet USDC comes from faucet.circle.com. */
export const USDC_MINT: Record<SolanaCluster, string> = {
  'mainnet-beta': 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  devnet: '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU',
  testnet: '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU',
};

const query = (cluster: SolanaCluster) => (cluster === 'mainnet-beta' ? '' : `?cluster=${cluster}`);
export const explorerTx = (cluster: SolanaCluster, signature: string) => `https://solscan.io/tx/${signature}${query(cluster)}`;
export const explorerAccount = (cluster: SolanaCluster, address: string) => `https://solscan.io/account/${address}${query(cluster)}`;
export const SOLANA_CLUSTERS = ['mainnet-beta', 'devnet', 'testnet'] as const satisfies readonly SolanaCluster[];

/** CAIP-2 ids (genesis hash prefixes), as Solana Actions name a chain in `X-Blockchain-Ids`. */
export const SOLANA_CAIP2: Record<SolanaCluster, string> = {
  'mainnet-beta': 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp',
  devnet: 'solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1',
  testnet: 'solana:4uhcVJyU9pJkvQyS88uRDiswHXSCkY3z',
};
