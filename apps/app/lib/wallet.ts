import { getWallets } from "@wallet-standard/app";
import type { Wallet, WalletAccount } from "@wallet-standard/base";
import bs58 from "bs58";
import { useSyncExternalStore } from "react";

/**
 * Solana wallets through the Wallet Standard: Phantom, Solflare, Backpack and any other wallet that registers itself
 * (browser extensions and the in-app browsers of mobile wallets alike). No wallet-specific code.
 */

// the parts of the Solana wallet features we call (@solana/wallet-standard-features, inlined to keep the bundle small)
type ConnectFeature = { "standard:connect": { connect(input?: { silent?: boolean }): Promise<{ accounts: readonly WalletAccount[] }> } };
type SignMessageFeature = {
  "solana:signMessage": { signMessage(...inputs: { account: WalletAccount; message: Uint8Array }[]): Promise<readonly { signature: Uint8Array }[]> };
};
type SignTransactionFeature = {
  "solana:signTransaction": {
    signTransaction(...inputs: { account: WalletAccount; transaction: Uint8Array; chain?: string }[]): Promise<readonly { signedTransaction: Uint8Array }[]>;
  };
};
type SignAndSendFeature = {
  "solana:signAndSendTransaction": {
    signAndSendTransaction(...inputs: { account: WalletAccount; transaction: Uint8Array; chain: string }[]): Promise<readonly { signature: Uint8Array }[]>;
  };
};

export type SolanaCluster = "mainnet-beta" | "devnet" | "testnet";
/** The Wallet Standard chain id for a cluster ("solana:devnet"). */
export const solanaChain = (cluster: SolanaCluster) => `solana:${cluster === "mainnet-beta" ? "mainnet" : cluster}`;

/** A wallet we can sign in with: it connects, signs messages and speaks Solana. */
function isSolanaWallet(wallet: Wallet): boolean {
  return "standard:connect" in wallet.features
    && "solana:signMessage" in wallet.features
    && wallet.chains.some((c) => c.startsWith("solana:"));
}

// useSyncExternalStore needs the same array back until something changes
let snapshot: readonly Wallet[] | null = null;
const refresh = () => { snapshot = getWallets().get().filter(isSolanaWallet); };
const current = () => { if (!snapshot) refresh(); return snapshot!; };
const NONE: readonly Wallet[] = [];
function subscribe(notify: () => void) {
  const wallets = getWallets();
  // wallets register when they are ready, which can be after the page has loaded
  const update = () => { refresh(); notify(); };
  const offs = [wallets.on("register", update), wallets.on("unregister", update)];
  return () => offs.forEach((off) => off());
}

/**
 * The installed Solana wallets, for rendering. Prerendered pages have none; the client re-renders once it has looked,
 * so a hydrated button is never left disabled with Phantom installed.
 */
export const useSolanaWallets = (): readonly Wallet[] => useSyncExternalStore(subscribe, current, () => NONE);
export const useHasWallet = () => useSolanaWallets().length > 0;

export interface ConnectedWallet {
  wallet: Wallet;
  account: WalletAccount;
  /** Base58 public key, exactly as the wallet gives it (case matters). */
  address: string;
  /** Signs the server's Sign In With Solana text; the signature comes back base58, as the API expects. */
  sign(message: string): Promise<string>;
}

/** Asks the wallet for an account (the wallet shows its own approval prompt the first time). */
export async function connectWallet(wallet: Wallet): Promise<ConnectedWallet> {
  const { accounts } = await (wallet.features as ConnectFeature)["standard:connect"].connect();
  const account = accounts.find((a) => a.chains.some((c) => c.startsWith("solana:"))) ?? accounts[0];
  if (!account) throw new Error("no_account");
  return {
    wallet,
    account,
    address: account.address,
    sign: async (message) => {
      const [signed] = await (wallet.features as SignMessageFeature)["solana:signMessage"].signMessage({ account, message: new TextEncoder().encode(message) });
      if (!signed) throw new Error("no_signature");
      return bs58.encode(signed.signature);
    },
  };
}

async function accountOf(wallet: Wallet, account?: WalletAccount): Promise<WalletAccount> {
  return account ?? wallet.accounts[0] ?? (await connectWallet(wallet)).account;
}

/**
 * Has the wallet sign a serialized transaction without sending it; returns the signed transaction bytes (send them
 * yourself, e.g. through the API or an RPC). Uses the connected account unless one is given.
 */
export async function signTransaction(
  wallet: Wallet,
  transaction: Uint8Array,
  options: { account?: WalletAccount; chain?: string } = {},
): Promise<Uint8Array> {
  const feature = (wallet.features as Partial<SignTransactionFeature>)["solana:signTransaction"];
  if (!feature) throw new Error("wallet_cannot_sign_transactions");
  const account = await accountOf(wallet, options.account);
  const [signed] = await feature.signTransaction({ account, transaction, ...(options.chain ? { chain: options.chain } : {}) });
  if (!signed) throw new Error("no_signature");
  return signed.signedTransaction;
}

/** Has the wallet sign and send a serialized transaction on `chain` (see `solanaChain`); returns the base58 signature (the tx id). */
export async function signAndSendTransaction(
  wallet: Wallet,
  transaction: Uint8Array,
  options: { chain: string; account?: WalletAccount },
): Promise<string> {
  const feature = (wallet.features as Partial<SignAndSendFeature>)["solana:signAndSendTransaction"];
  if (!feature) throw new Error("wallet_cannot_send_transactions");
  const account = await accountOf(wallet, options.account);
  const [sent] = await feature.signAndSendTransaction({ account, transaction, chain: options.chain });
  if (!sent) throw new Error("no_signature");
  return bs58.encode(sent.signature);
}

/** Where to send someone who has no Solana wallet yet. */
export const GET_WALLET_URL = "https://phantom.app/download";

export type { Wallet };
