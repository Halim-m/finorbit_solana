/**
 * TEMPORARY: the old BSC claim flow in wallet/page.tsx still sends an EVM transaction through window.ethereum.
 * Sign-in and wallet linking are on Solana (lib/wallet.ts); this file goes away when claims move to Solana.
 */
import { createWalletClient, custom, defineChain, type Address, type Chain, type EIP1193Provider } from "viem";
import { bsc, bscTestnet } from "viem/chains";

declare global {
  interface Window {
    ethereum?: EIP1193Provider;
  }
}

/** Asks the browser wallet for an account; `sign` signs with it (personal_sign, what the server's SIWE message expects). */
export async function connectWallet() {
  const provider = window.ethereum;
  if (!provider) throw new Error("no_wallet");
  const [address] = (await provider.request({ method: "eth_requestAccounts" })) as Address[];
  if (!address) throw new Error("no_account");
  const client = createWalletClient({ account: address, transport: custom(provider) });
  return { address, sign: (message: string) => client.signMessage({ account: address, message }) };
}

/** Moves the wallet to a chain, adding it when the wallet does not know it yet. */
export async function switchChain(chainId: number) {
  const provider = window.ethereum;
  if (!provider) throw new Error("no_wallet");
  try {
    await provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId: `0x${chainId.toString(16)}` }] });
  } catch (error) {
    if ((error as { code?: number }).code !== 4902) throw error;
    const known: Record<number, { chainName: string; rpc: string; explorer: string }> = {
      56: { chainName: "BNB Smart Chain", rpc: "https://bsc-dataseed.binance.org", explorer: "https://bscscan.com" },
      97: { chainName: "BSC Testnet", rpc: "https://data-seed-prebsc-1-s1.binance.org:8545", explorer: "https://testnet.bscscan.com" },
    };
    const c = known[chainId];
    if (!c) throw error;
    await provider.request({
      method: "wallet_addEthereumChain",
      params: [{ chainId: `0x${chainId.toString(16)}`, chainName: c.chainName, rpcUrls: [c.rpc], blockExplorerUrls: [c.explorer], nativeCurrency: { name: "BNB", symbol: "BNB", decimals: 18 } }],
    });
  }
}

export const explorerTx = (chainId: number, hash: string) =>
  `${chainId === 56 ? "https://bscscan.com" : "https://testnet.bscscan.com"}/tx/${hash}`;

/** The chain the reward contract lives on, for sending the claim; another id gets a minimal definition. */
export function rewardChain(chainId: number): Chain {
  if (chainId === bsc.id) return bsc;
  if (chainId === bscTestnet.id) return bscTestnet;
  return defineChain({ id: chainId, name: `Chain ${chainId}`, nativeCurrency: { name: "Native", symbol: "ETH", decimals: 18 }, rpcUrls: { default: { http: [] } } });
}
