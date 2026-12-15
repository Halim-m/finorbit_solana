"use client";

import { useSession, useSupport } from "@finscope/app-core";
import type { SupportBody } from "@finscope/contracts";
import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { Shell } from "@/components/Shell";
import { Icon } from "@/components/icons";
import { useApp } from "@/lib/app-context";
import { errorKey } from "@/lib/errors";
import type { Key } from "@/lib/t";

type Kind = SupportBody["kind"];
const KINDS: [Kind, Key][] = [["data_correction", "kindDataCorrection"], ["complaint", "kindComplaint"], ["suggestion", "kindSuggestion"], ["other", "kindOther"]];
const STATUS: Record<string, [string, Key]> = { open: ["", "stOpen"], reviewing: ["b", "stReviewing"], resolved: ["g", "stResolved"], rejected: ["r", "stRejected"] };
const KIND_KEY: Record<string, Key> = { data_correction: "kindDataCorrection", complaint: "kindComplaint", suggestion: "kindSuggestion", other: "kindOther" };

export default function SupportPage() {
  const { t, lang } = useApp();
  const { client } = useSession();
  const qc = useQueryClient();
  const mine = useSupport();
  const [kind, setKind] = useState<Kind>("data_correction");
  const [token, setToken] = useState("");
  const [network, setNetwork] = useState("");
  const [txHash, setTxHash] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const send = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const body: SupportBody = { kind, message: message.trim(), ...(token.trim() ? { token: token.trim() } : {}), ...(network.trim() ? { network: network.trim() } : {}), ...(txHash.trim() ? { txHash: txHash.trim() } : {}) };
      await client.request("POST", "/support", { body });
      setMessage(""); setToken(""); setNetwork(""); setTxHash("");
      setMsg({ ok: true, text: t("requestSent") });
      await qc.invalidateQueries({ queryKey: ["support"] });
    } catch (e) { setMsg({ ok: false, text: t(errorKey(e)) }); } finally { setBusy(false); }
  };
  const fix = kind === "data_correction";
  return (
    <Shell>
      <main className="wrap" style={{ maxWidth: 820, display: "flex", flexDirection: "column", gap: 20 }}>
        <Link className="row" href="/account/" style={{ fontWeight: 900 }}><Icon name="back" />{t("settings")}</Link>
        <div><h1>{t("support")}</h1><p className="muted" style={{ marginTop: 6 }}>{t("supportIntro")}</p></div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }} role="tablist">
          {KINDS.map(([k, key]) => <button key={k} role="tab" aria-selected={kind === k} className={`chip ${kind === k ? "on" : ""}`} onClick={() => setKind(k)}>{t(key)}</button>)}
        </div>
        <section className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          {fix && (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,160px),1fr))", gap: 12 }}>
              <label className="field"><span className="lbl">{t("fToken")}</span><input className="input filled" maxLength={60} value={token} onChange={(e) => setToken(e.target.value)} placeholder="NOVA" /></label>
              <label className="field"><span className="lbl">{t("fNetwork")}</span><input className="input filled" maxLength={30} value={network} onChange={(e) => setNetwork(e.target.value)} placeholder="Solana" /></label>
              <label className="field" style={{ gridColumn: "1 / -1" }}><span className="lbl">{t("fTxHash")}</span><input className="input filled" maxLength={100} value={txHash} onChange={(e) => setTxHash(e.target.value)} placeholder="5Kd3…" /></label>
            </div>
          )}
          <label className="field"><span className="lbl">{t("fMessage")}</span><textarea className="input filled" maxLength={2000} value={message} onChange={(e) => setMessage(e.target.value)} /></label>
          {msg && <div className={msg.ok ? "notice ok" : "err"} role="status">{msg.text}</div>}
          <button className="btn y lg" disabled={busy || message.trim().length < 10 || (fix && !token.trim())} onClick={send}>{t("sendRequest")}</button>
        </section>
        <section className="card flat">
          <h2 style={{ marginBottom: 6 }}>{t("myRequests")}</h2>
          {mine.data && mine.data.requests.length === 0 && <div className="empty"><h3>{t("noRequests")}</h3><p className="muted">{t("noRequestsBody")}</p></div>}
          {mine.data?.requests.map((r) => {
            const [tone, key] = STATUS[r.status] ?? ["", "stOpen" as Key];
            return (
              <div key={r.id} style={{ padding: "12px 0", borderBottom: "2px solid var(--line)" }}>
                <div className="row between"><div><b>{t(KIND_KEY[r.kind] ?? "kindOther")}{r.token ? ` · ${r.token}` : ""}</b><div className="lbl">{new Date(r.createdAt).toLocaleDateString(lang === "tr" ? "tr-TR" : "en-US")}</div></div><span className={`tag ${tone}`}>{t(key)}</span></div>
                <p className="muted" style={{ fontSize: 14, marginTop: 6 }}>{r.message}</p>
                {r.reply && <div className="notice info" style={{ marginTop: 8 }}><span style={{ fontSize: 14 }}><b>{t("teamReply")}:</b> {r.reply}</span></div>}
              </div>
            );
          })}
        </section>
      </main>
    </Shell>
  );
}
