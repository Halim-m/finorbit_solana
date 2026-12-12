import { ClaimStatus, ClaimTransaction } from "@finscope/contracts";
import type { ApiClient } from "@finscope/app-core";
import bs58 from "bs58";
import { API_URL } from "./config";

/** Has the winner's wallet sign a serialized transaction and returns the signed bytes (it does not send it). */
export type TxSigner = (transaction: Uint8Array) => Promise<Uint8Array>;
/** The wallet that will sign: its base58 address (case matters) and how it signs. */
export interface ClaimSigner {
  address: string;
  signTransaction: TxSigner;
}

export class ClaimError extends Error {
  constructor(readonly reason: "wrong_account" | "failed" | "pending") {
    super(reason);
  }
}

const toBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const fromBase64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
/** A signed transaction's id: its first signature (the fee payer's), after the one-byte signature count. */
const transactionId = (signed: Uint8Array) => bs58.encode(signed.slice(1, 65));
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Step 1: the server hands out the treasury-signed claim transaction (the same one until it expires). */
export const requestClaim = (client: ApiClient, campaignId: number) =>
  client.request("POST", `/campaigns/${campaignId}/claim`, { schema: ClaimTransaction });

/**
 * Step 2: the payout wallet signs (as fee payer), the API broadcasts it, and we wait for the chain. Returns the
 * landed claim's signature. The wallet only signs, so no RPC is needed in the browser.
 */
export async function signAndConfirmClaim(client: ApiClient, data: ClaimTransaction, signer: ClaimSigner): Promise<string> {
  if (data.status === "claimed" && data.claimTx) return data.claimTx;
  if (!data.transaction) throw new ClaimError("failed");
  if (signer.address !== data.account) throw new ClaimError("wrong_account");
  const signed = await signer.signTransaction(fromBase64(data.transaction));
  const path = `/campaigns/${data.campaignId}/claim/confirm`;
  let status = await client.request("POST", path, { body: { transaction: toBase64(signed) }, schema: ClaimStatus });
  const signature = transactionId(signed);
  for (let i = 0; status.status === "pending" && i < 15; i++) {
    await wait(2000);
    status = await client.request("POST", path, { body: { signature }, schema: ClaimStatus });
  }
  if (status.status === "claimed" && status.claimTx) return status.claimTx;
  throw new ClaimError(status.status === "failed" ? "failed" : "pending");
}

/** The claim as a Solana Action, opened through dial.to: the winner's wallet can claim from any Blink-aware place. */
export function blinkUrl(campaignId: number, cluster?: string): string {
  const action = `solana-action:${API_URL.replace(/\/$/, "")}/actions/claim/${campaignId}`;
  return `https://dial.to/?action=${encodeURIComponent(action)}${cluster && cluster !== "mainnet-beta" ? `&cluster=${cluster}` : ""}`;
}
