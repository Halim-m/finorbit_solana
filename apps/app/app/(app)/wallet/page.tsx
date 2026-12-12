"use client";

import { NonceResponse, ClaimResponse, WalletList } from "@finscope/contracts";
import { distributorAbi } from "@finscope/chain";
import { ApiError, useEarnings, useSession, useWallets } from "@finscope/app-core";
import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { createPublicClient, createWalletClient, custom, getAddress, type Address, type Hex } from "viem";
import { Busy } from "@/components/Busy";
import { Shell } from "@/components/Shell";
import { Orbi } from "@/components/Orbi";
import { useApp } from "@/lib/app-context";
import { errorKey } from "@/lib/errors";
import { WalletButton } from "@/components/WalletButton";
// TEMPORARY: the claim below is still the BSC flow; sign-in and linking use the Solana wallet (lib/wallet.ts)
import { connectWallet, explorerTx, rewardChain, switchChain } from "@/lib/evm-claim";
import { connectWallet as connectSolanaWallet, useHasWallet, type Wallet as SolanaWallet } from "@/lib/wallet";

const fmt = (n: string) => Number(n).toLocaleString("tr-TR", { maximumFractionDigits: 2 });
const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
const NETWORK: Record<number, string> = { 56: "BSC", 97: "BSC Testnet" };

type Sheet =
  | { step: "loading"; campaignId: number; title: string }
  | { step: "confirm" | "signing"; campaignId: number; title: string; data: ClaimResponse }
  | { step: "done"; campaignId: number; title: string; data: ClaimResponse; hash: string }
  | { step: "fail"; campaignId: number; title: string; data?: ClaimResponse; message: string };

export default function Wallet() {
  const walletThere = useHasWallet();
  const { t, lang } = useApp();
  const session = useSession();
  const { client } = session;
  const qc = useQueryClient();
  const earnings = useEarnings();
  const wallets = useWallets();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [amount, setAmount] = useState("0");
  const [mergeOffer, setMergeOffer] = useState(false);

  const guard = async (key: string, work: () => Promise<void>) => {
    setBusy(key);
    setError(null);
    try { await work(); } catch (e) {
      const code = (e as { code?: number | string }).code;
      setError(code === 4001 || code === "ACTION_REJECTED" ? t("somethingWrong") : t(errorKey(e)));
    } finally { setBusy(null); }
  };

  const addWallet = (picked: SolanaWallet) => guard("add", async () => {
    const w = await connectSolanaWallet(picked);
    const n = await client.request("POST", "/wallets/nonce", { body: { address: w.address }, schema: NonceResponse });
    try {
      await client.request("POST", "/wallets/verify", { body: { nonce: n.nonce, signature: await w.sign(n.message) }, schema: WalletList });
    } catch (e) {
      if (e instanceof ApiError && e.code === "wallet_taken") { setMergeOffer(true); return; }
      throw e;
    }
    await qc.invalidateQueries({ queryKey: ["wallets"] });
  });
  /** The wallet is the other account's: signing again with it brings that account in. */
  const mergeWallet = (picked: SolanaWallet) => guard("merge", async () => {
    const w = await connectSolanaWallet(picked);
    const n = await client.request("POST", "/wallets/nonce", { body: { address: w.address }, schema: NonceResponse });
    await client.request("POST", "/me/merge", { body: { method: "wallet", nonce: n.nonce, signature: await w.sign(n.message) } });
    setMergeOffer(false);
    await Promise.all([qc.invalidateQueries({ queryKey: ["wallets"] }), qc.invalidateQueries({ queryKey: ["earnings"] }), session.refreshProfile()]);
  });
  const makePayout = (address: string) => guard(`p${address}`, async () => {
    await client.request("PUT", "/wallets/payout", { body: { address } });
    await qc.invalidateQueries({ queryKey: ["wallets"] });
  });
  const unlink = (address: string) => guard(`u${address}`, async () => {
    await client.request("DELETE", `/wallets/${address}`);
    await qc.invalidateQueries({ queryKey: ["wallets"] });
  });

  /** Step 1: the server gives the proof and we show what is about to happen. */
  const openClaim = async (campaignId: number, title: string, amt: string) => {
    setAmount(amt);
    setSheet({ step: "loading", campaignId, title });
    try {
      const data = await client.request("GET", `/campaigns/${campaignId}/claim`, { schema: ClaimResponse });
      setSheet({ step: "confirm", campaignId, title, data });
    } catch (e) {
      setSheet({ step: "fail", campaignId, title, message: t(errorKey(e)) });
    }
  };
  /** Step 2: the person's own wallet sends the transaction. */
  const approve = async () => {
    if (!sheet || sheet.step !== "confirm") return;
    const { data, campaignId, title } = sheet;
    setSheet({ step: "signing", campaignId, title, data });
    try {
      const w = await connectWallet();
      if (getAddress(w.address) !== getAddress(data.account)) {
        setSheet({ step: "fail", campaignId, title, data, message: `${t("wrongAccount")} ${short(data.account)}` });
        return;
      }
      await switchChain(data.chainId);
      const walletClient = createWalletClient({ account: w.address, transport: custom(window.ethereum!) });
      const hash = await walletClient.writeContract({
        address: data.contract as Address,
        abi: distributorAbi,
        functionName: "claim",
        args: [BigInt(data.distributionId), data.account as Address, BigInt(data.amountUnits), data.proof as Hex[]],
        // viem refuses to send without one ("No chain was provided"): the reward chain, which the wallet was just moved to
        chain: rewardChain(data.chainId),
      });
      const pub = createPublicClient({ transport: custom(window.ethereum!) });
      await pub.waitForTransactionReceipt({ hash }).catch(() => undefined);
      await qc.invalidateQueries({ queryKey: ["earnings"] });
      setSheet({ step: "done", campaignId, title, data, hash });
    } catch (e) {
      const code = (e as { code?: number | string }).code;
      setSheet({ step: "fail", campaignId, title, data, message: code === 4001 || code === "ACTION_REJECTED" ? t("withdrawFailBody") : t(errorKey(e)) });
    }
  };

  const e = earnings.data;
  const statusTag = (s: string) => s === "claimed" ? ["g", t("claimed")] : s === "claimable" ? ["y", t("claimable")] : s === "void" ? ["r", t("voided")] : ["", t("pending")];
  return (
    <Shell>
      <main className="wrap">
        <h1 style={{ marginBottom: 20 }}>{t("wallet")}</h1>
        {(earnings.isError || wallets.isError) && <div className="err" role="alert" style={{ marginBottom: 16 }}>{t("offline")}</div>}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,340px),1fr))", gap: 24, alignItems: "start" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
            <div className="card">
              <div className="lbl">{t("totalEarned")}</div>
              <div className="prize" style={{ fontSize: 60, margin: "8px 0 12px" }}>${e ? fmt(e.total) : "—"}</div>
              <hr className="rule" />
              <div className="lbl">{t("withdrawable")}</div>
              <div className="mono" style={{ fontSize: 30, color: "var(--green)" }}>${e ? fmt(e.claimable) : "—"}</div>
              <p className="muted" style={{ fontSize: 13, marginTop: 12 }}>{t("withdrawHint")}</p>
            </div>
            {error && <div className="err" role="alert">{error}</div>}
            {mergeOffer && (
              <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10, background: "var(--blue-soft)" }}>
                <h3>{t("mergeTitle")}</h3>
                <p style={{ fontSize: 14 }}>{t("mergeWalletBody")}</p>
                <WalletButton className="btn y" disabled={!!busy} onPick={mergeWallet}>{t("mergeSignWallet")}</WalletButton>
                <button className="btn sm" onClick={() => setMergeOffer(false)}>{t("cancel")}</button>
              </div>
            )}
            <div className="card flat">
              <h2 style={{ marginBottom: 6 }}>{t("yourCampaigns")}</h2>
              {e && e.items.length === 0 && <div className="empty"><p className="muted">{t("empty")}</p></div>}
              <table className="table"><tbody>
                {e?.items.map((it) => {
                  const [tone, label] = statusTag(it.status);
                  return (
                    <tr key={it.campaignId}>
                      <td><b>{it.title[lang]}</b><div className="lbl">${fmt(it.amount)}{it.claimDeadline && it.status === "claimable" ? ` · ${t("deadline")} ${new Date(it.claimDeadline).toLocaleDateString(lang === "tr" ? "tr-TR" : "en-US")}` : ""}</div></td>
                      <td className="num">
                        {it.social === "pending" || it.social === "unavailable" ? <Link className="btn y sm" href={`/steps/?id=${it.campaignId}`}>{t("stepsPending")}</Link> : it.status === "claimable" ? <button className="btn y sm" disabled={!!sheet || !walletThere} onClick={() => openClaim(it.campaignId, it.title[lang], it.amount)}>{t("withdraw")}</button> : <span className={`tag ${tone}`}>{label}</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody></table>
            </div>
          </div>
          <aside className="card">
            <h2 style={{ marginBottom: 12 }}>{t("linkedWallets")}</h2>
            {wallets.data?.wallets.length === 0 && <p className="muted" style={{ marginBottom: 10 }}>{t("needWallet")}</p>}
            {wallets.data?.wallets.map((w) => (
              <div key={w.address} className="row between" style={{ padding: "12px 0", borderBottom: "2px solid var(--line)", gap: 8, flexWrap: "wrap" }}>
                <div><b className="mono">{short(w.address)}</b><div className="lbl">{t("verified")}</div></div>
                <div className="row" style={{ gap: 8 }}>
                  {w.payout ? <span className="tag y">{t("payoutAddress")}</span> : <button className="btn sm" disabled={!!busy} onClick={() => makePayout(w.address)}>{t("makePayout")}</button>}
                  {!w.payout && <button className="btn sm" disabled={!!busy} onClick={() => unlink(w.address)}>{t("unlink")}</button>}
                </div>
              </div>
            ))}
            <div style={{ marginTop: 14, display: "flex", flexDirection: "column", gap: 10 }}>
              <WalletButton className="btn block" disabled={busy === "add"} onPick={addWallet}>+ {t("addWallet")}</WalletButton>
            </div>
          </aside>
        </div>
      </main>

      {sheet && (
        <div className="sheet" role="dialog" aria-modal="true" aria-label={t("confirmWithdraw")}>
          <div className="card" style={{ display: "flex", flexDirection: "column", gap: 14, alignItems: "center", textAlign: "center" }}>
            {sheet.step === "loading" && <Busy />}
            {sheet.step === "confirm" && (
              <>
                <div className="lbl">{t("amountToWithdraw")}</div>
                <div className="prize" style={{ fontSize: 52 }}>${fmt(amount)}</div>
                <div style={{ width: "100%", textAlign: "left" }}>
                  <div className="kv"><span className="muted">{t("toAddress")}</span><b className="mono">{short(sheet.data.account)}</b></div>
                  <div className="kv"><span className="muted">{t("network")}</span><b>{NETWORK[sheet.data.chainId] ?? sheet.data.chainId}</b></div>
                  <div className="kv"><span className="muted">{t("gasEstimate")}</span><b>{t("gasNeeded")}</b></div>
                </div>
                <div className="notice info" style={{ textAlign: "left" }}><span style={{ fontSize: 13 }}>{t("signNote")}</span></div>
                <button className="btn y lg block" onClick={approve}>{t("approveInWallet")}</button>
                <button className="btn block" onClick={() => setSheet(null)}>{t("cancel")}</button>
              </>
            )}
            {sheet.step === "signing" && (
              <>
                <Orbi mood="scan" size={110} moon="fast" />
                <h2>{t("signingTitle")}</h2>
                <p className="muted">{t("signingBody")}</p>
              </>
            )}
            {sheet.step === "done" && (
              <>
                <Orbi mood="money" motion="bob" size={130} />
                <span className="tag g" style={{ height: 32, padding: "0 16px" }}>{t("withdrawDone")}</span>
                <p className="muted">{t("withdrawDoneBody")}</p>
                <a href={explorerTx(sheet.data.chainId, sheet.hash)} target="_blank" rel="noreferrer" className="muted" style={{ textDecoration: "underline" }}>{t("viewTx")} · <span className="mono">{short(sheet.hash)}</span></a>
                <button className="btn y lg block" onClick={() => setSheet(null)}>{t("backToWallet")}</button>
              </>
            )}
            {sheet.step === "fail" && (
              <>
                <span className="tag r" style={{ height: 32, padding: "0 16px" }}>{t("withdrawFail")}</span>
                <p className="muted">{sheet.message}</p>
                <p className="muted" style={{ fontSize: 13 }}>{t("withdrawFailBody")}</p>
                <button className="btn y lg block" onClick={() => openClaim(sheet.campaignId, sheet.title, amount)}>{t("tryAgain")}</button>
                <button className="btn block" onClick={() => setSheet(null)}>{t("cancel")}</button>
              </>
            )}
          </div>
        </div>
      )}
    </Shell>
  );
}
