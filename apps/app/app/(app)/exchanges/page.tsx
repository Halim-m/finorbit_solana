"use client";

import { useExchanges, useSession } from "@finscope/app-core";
import { ExchangeView, type ExchangeName } from "@finscope/contracts";
import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { Busy } from "@/components/Busy";
import { Icon } from "@/components/icons";
import { Shell } from "@/components/Shell";
import { useApp } from "@/lib/app-context";
import { errorKey } from "@/lib/errors";

const NAMES: Record<ExchangeName, string> = { binance: "Binance", okx: "OKX", bybit: "Bybit", coinbase: "Coinbase" };
const ALL = Object.keys(NAMES) as ExchangeName[];
/** Where each exchange's API keys are made: the user goes straight there instead of hunting through settings. */
const API_PAGE: Record<ExchangeName, string> = {
  binance: "https://www.binance.com/en/my/settings/api-management",
  okx: "https://www.okx.com/account/my-api",
  bybit: "https://www.bybit.com/app/user/api-management",
  coinbase: "https://portal.cdp.coinbase.com/projects/api-keys",
};

export default function ExchangesPage() {
  const { t, lang } = useApp();
  const { client } = useSession();
  const qc = useQueryClient();
  const q = useExchanges();
  const [pick, setPick] = useState<ExchangeName>("binance");
  const [apiKey, setApiKey] = useState("");
  const [apiSecret, setApiSecret] = useState("");
  const [passphrase, setPassphrase] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const supported = q.data?.supported ?? [];
  const connected = q.data?.exchanges ?? [];
  const run = async (key: string, work: () => Promise<void>) => { setBusy(key); setError(null); try { await work(); await qc.invalidateQueries({ queryKey: ["exchanges"] }); } catch (e) { setError(t(errorKey(e))); } finally { setBusy(null); } };
  const connect = () => run("connect", async () => {
    await client.request("POST", "/exchanges", { body: { exchange: pick, apiKey: apiKey.trim(), apiSecret: apiSecret.trim(), ...(passphrase.trim() ? { passphrase: passphrase.trim() } : {}) }, schema: ExchangeView });
    setApiKey(""); setApiSecret(""); setPassphrase("");
  });
  const sync = (e: ExchangeName) => run(`s${e}`, async () => { await client.request("POST", `/exchanges/${e}/sync`, { schema: ExchangeView }); });
  const remove = (e: ExchangeName) => run(`d${e}`, async () => { await client.request("DELETE", `/exchanges/${e}`); });
  const date = (iso: string | null) => (iso ? new Date(iso).toLocaleString(lang === "tr" ? "tr-TR" : "en-US", { dateStyle: "medium", timeStyle: "short" }) : "—");
  return (
    <Shell>
      <main className="wrap" style={{ maxWidth: 760, display: "flex", flexDirection: "column", gap: 16 }}>
        <Link className="row" href="/account/" style={{ fontWeight: 900 }}><Icon name="back" />{t("settings")}</Link>
        <div><h1>{t("exchanges")}</h1><p className="muted" style={{ marginTop: 6 }}>{t("exchangesIntro")}</p></div>
        {q.isLoading && <Busy />}
        {q.data && connected.length === 0 && <div className="empty"><h3>{t("exNone")}</h3><p className="muted">{t("exNoneBody")}</p></div>}
        {connected.map((c) => (
          <section key={c.exchange} className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div className="row between"><div><b style={{ fontSize: 18 }}>{NAMES[c.exchange]}</b><div className="lbl">…{c.keyHint}</div></div><span className={`tag ${c.status === "connected" ? "g" : "r"}`}>{c.status === "connected" ? t("exConnected") : t("exError")}</span></div>
            <div className="kv"><span className="muted">{t("exTrades")}</span><b className="mono">{c.trades ?? "—"}</b></div>
            <div className="kv"><span className="muted">{t("exAssets")}</span><b className="mono">{c.assets ?? "—"}</b></div>
            <div className="kv"><span className="muted">{t("exLastSync")}</span><b>{date(c.lastSyncAt)}</b></div>
            <div className="row" style={{ gap: 8 }}><button className="btn sm" disabled={!!busy || !c.supported} onClick={() => sync(c.exchange)}>{t("exSync")}</button><button className="btn sm danger" disabled={!!busy} onClick={() => remove(c.exchange)}>{t("exRemove")}</button></div>
          </section>
        ))}
        <section className="card flat" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }} role="tablist">
            {ALL.map((e) => { const ok = supported.includes(e); return <button key={e} role="tab" aria-selected={pick === e} disabled={!ok} className={`chip ${pick === e ? "on" : ""}`} onClick={() => setPick(e)}>{NAMES[e]}{!ok && ` · ${t("exSoon")}`}</button>; })}
          </div>
          <div className="notice ok"><span style={{ fontSize: 13 }}>{t("exSafe")}</span></div>
          <details className="card flat" style={{ padding: 12 }}>
            <summary style={{ cursor: "pointer", fontWeight: 800 }}>{t("exHowTitle")}</summary>
            <ol style={{ margin: "10px 0 0", paddingLeft: 20, display: "flex", flexDirection: "column", gap: 6, fontSize: 14 }}>
              {t(`exHow_${pick}` as never).split("|").map((step: string) => <li key={step}>{step}</li>)}
            </ol>
            <p className="muted" style={{ fontSize: 13, margin: "10px 0" }}>{t("exHowReadOnly")}</p>
            <a className="btn sm" href={API_PAGE[pick]} target="_blank" rel="noopener noreferrer">{t("exHowOpen")} · {NAMES[pick]} ↗</a>
          </details>
          <label className="field"><span className="lbl">{pick === "coinbase" ? t("exKeyName") : t("exApiKey")}</span><input className="input filled" autoComplete="off" spellCheck={false} value={apiKey} onChange={(e) => setApiKey(e.target.value)} /></label>
          {pick === "coinbase"
            ? <label className="field"><span className="lbl">{t("exPrivateKey")}</span><textarea className="input filled" rows={5} autoComplete="off" spellCheck={false} placeholder="-----BEGIN EC PRIVATE KEY-----" value={apiSecret} onChange={(e) => setApiSecret(e.target.value)} /></label>
            : <label className="field"><span className="lbl">{t("exApiSecret")}</span><input className="input filled" type="password" autoComplete="off" value={apiSecret} onChange={(e) => setApiSecret(e.target.value)} /></label>}
          {pick === "okx" && <label className="field"><span className="lbl">{t("exPassphrase")}</span><input className="input filled" type="password" autoComplete="off" value={passphrase} onChange={(e) => setPassphrase(e.target.value)} /></label>}
          {error && <div className="err" role="alert">{error}</div>}
          <button className="btn y lg" disabled={!!busy || !supported.includes(pick) || apiKey.trim().length < 8 || apiSecret.trim().length < 8} onClick={connect}>{t("exConnect")}</button>
        </section>
      </main>
    </Shell>
  );
}
