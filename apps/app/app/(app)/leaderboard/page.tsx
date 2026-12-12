"use client";

import { useBoard, useBoards } from "@finscope/app-core";
import { useState } from "react";
import { Busy } from "@/components/Busy";
import { Shell } from "@/components/Shell";
import { useApp } from "@/lib/app-context";

export default function Leaderboard() {
  const { t, lang } = useApp();
  const boards = useBoards();
  const [picked, setPicked] = useState<number | null>(null);
  const list = boards.data?.boards ?? [];
  const current = picked ?? list[0]?.id ?? null;
  const q = useBoard(current);
  const meta = list.find((b) => b.id === current);
  const fmt = (score: string) => (meta?.kind === "earned" ? `$${score}` : `${Number(score).toLocaleString(lang === "tr" ? "tr-TR" : "en-US")}${meta?.unit ? ` ${meta.unit[lang]}` : ""}`);
  return (
    <Shell>
      <main className="wrap" style={{ maxWidth: 860 }}>
        <h1 style={{ marginBottom: 16 }}>{t("leaderboard")}</h1>
        {list.length > 1 && (
          <div style={{ display: "flex", gap: 8, marginBottom: 18, overflowX: "auto", paddingBottom: 4 }} role="tablist">
            {list.map((b) => <button key={b.id} role="tab" aria-selected={b.id === current} className={`chip ${b.id === current ? "on" : ""}`} onClick={() => setPicked(b.id)}>{b.title[lang]}</button>)}
          </div>
        )}
        {(boards.isError || q.isError) && <div className="err" role="alert">{t("offline")} <button className="btn sm" onClick={() => { void boards.refetch(); void q.refetch(); }}>{t("tryAgain")}</button></div>}
        {(boards.isLoading || (q.isLoading && current !== null)) && <Busy />}
        {q.data && q.data.top.length === 0 && <div className="empty"><p className="muted">{t("empty")}</p></div>}
        <ol style={{ listStyle: "none", padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: 12 }}>
          {q.data?.top.map((r) => (
            <li key={r.rank} className={`card ${r.rank > 3 ? "flat" : ""}`} style={{ padding: "14px 20px" }}>
              <div className="row"><b className={`mono ${r.rank > 3 ? "muted" : ""}`} style={{ width: 28 }}>{r.rank}</b><div className="coin" style={{ width: 34, height: 34, borderRadius: "50%", background: "var(--text)" }} /><b className="mono" style={{ flex: 1, overflowWrap: "anywhere" }}>{r.label}</b><b className="mono">{fmt(r.score)}</b></div>
            </li>
          ))}
        </ol>
        {q.data?.me && (
          <div className="card" style={{ background: "var(--yellow)", color: "var(--on-yellow)", marginTop: 22, padding: "14px 20px" }}>
            <div className="row"><b className="mono" style={{ width: 28 }}>{q.data.me.rank}</b><b style={{ flex: 1 }}>{t("you")}</b><b className="mono">{fmt(q.data.me.score)}</b></div>
          </div>
        )}
      </main>
    </Shell>
  );
}
