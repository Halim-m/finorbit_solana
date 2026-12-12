"use client";

import { useProfileSummary, useSession } from "@finscope/app-core";
import Link from "next/link";
import type { CSSProperties } from "react";
import { Busy } from "@/components/Busy";
import { Shell } from "@/components/Shell";
import { Timeline } from "@/components/Timeline";
import { useApp } from "@/lib/app-context";

const CATEGORY: Record<string, [string, string]> = {
  ai: ["AI", "AI"], defi: ["DeFi", "DeFi"], gaming: ["Oyun", "Gaming"], stablecoin: ["Stablecoin", "Stablecoin"], nft: ["NFT", "NFT"],
  meme: ["Meme", "Meme"], rwa: ["RWA", "RWA"], infrastructure: ["Altyapı", "Infrastructure"], layer1: ["Layer-1", "Layer-1"], layer2: ["Layer-2", "Layer-2"],
  lst: ["Likit staking", "Liquid staking"], depin: ["DePIN", "DePIN"], l1: ["Layer-1", "Layer-1"],
};
const TAG_EN: Record<string, string> = {
  "Aktif trader": "Active trader", "DeFi kullanıcısı": "DeFi user", "Uzun vadeci": "Long-term holder", "NFT koleksiyoncusu": "NFT collector", "Çok ağlı": "Multichain", "AI meraklısı": "AI enthusiast",
};
// the Solana analytics writes its tags in English
const TAG_TR: Record<string, string> = Object.fromEntries(Object.entries(TAG_EN).map(([tr, en]) => [en, tr]));
const SIZE: Record<string, [string, string]> = { shrimp: ["Karides", "Shrimp"], fish: ["Balık", "Fish"], dolphin: ["Yunus", "Dolphin"], whale: ["Balina", "Whale"] };
// "%10–20" -> 15 (the bar sits in the middle of its range)
const barWidth = (band: string) => { const m = /(\d+)\D+(\d+)/.exec(band); return m ? (Number(m[1]) + Number(m[2])) / 2 : band.startsWith("<") ? 5 : 50; };

export default function ProfilePage() {
  const { t, lang } = useApp();
  const { profile } = useSession();
  const q = useProfileSummary();
  const s = q.data?.summary;
  const L = lang === "tr" ? 0 : 1;
  const who = profile?.nickname ?? profile?.name ?? "—";
  return (
    <Shell>
      <main className="wrap" style={{ maxWidth: 980, display: "flex", flexDirection: "column", gap: 18 }}>
        <div className="row"><span className="avatar" style={{ width: 56, height: 56, fontSize: 24 }}>{who.slice(0, 1).toUpperCase()}</span><div style={{ flex: 1, minWidth: 0 }}><h1>{who}</h1><p className="muted" style={{ marginTop: 4, fontSize: 13 }}>{t("pProfileHint")}</p></div></div>
        {q.isLoading && <Busy />}
        {q.data && !s && <div className="empty"><h3>{t("profilePending")}</h3><p className="muted" style={{ maxWidth: 360 }}>{t("profilePendingBody")}</p></div>}
        {s && (
          <>
            {s.tags.length > 0 && <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>{s.tags.map((g) => <span key={g} className="tag y">{lang === "tr" ? (TAG_TR[g] ?? g) : (TAG_EN[g] ?? g)}</span>)}</div>}
            <div className="split" style={{ "--split": "minmax(0,1.3fr) minmax(280px,1fr)" } as CSSProperties}>
              <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                <section className="card flat" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  <b>{t("pCategories")}</b>
                  {s.categories.length === 0 && <p className="muted">—</p>}
                  {s.categories.map((c) => (
                    <div key={c.key} className="row"><span style={{ width: 96, fontSize: 13 }}>{CATEGORY[c.key]?.[L] ?? c.key.toUpperCase()}</span>
                      <div className="progress" style={{ flex: 1, height: 12 }}><span style={{ width: `${barWidth(c.share)}%`, borderRight: 0 }} /></div>
                      <span className="mono" style={{ width: 72, textAlign: "right", fontSize: 12 }}>{c.share}</span></div>
                  ))}
                </section>
                {s.timeline && s.timeline.some((m) => m.categories.length > 0) && (
                  <section className="card flat" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                    <div><b>{t("pTimeline")}</b><p className="muted" style={{ fontSize: 12, marginTop: 2 }}>{t("pTimelineHint")}</p></div>
                    <Timeline months={s.timeline} lang={lang === "tr" ? "tr" : "en"} label={(k) => CATEGORY[k]?.[L] ?? k.toUpperCase()} />
                  </section>
                )}
                <section className="card flat">
                  <b>{t("pActivity")}</b>
                  <div className="kv"><span className="muted">{t("pPortfolio")}</span><b className="mono">{s.portfolio ?? "—"}</b></div>
                  {s.size && <div className="kv"><span className="muted">{t("pSize")}</span><b>{SIZE[s.size]?.[L]}</b></div>}
                  <div className="kv"><span className="muted">{t("pTx")}</span><b className="mono">{s.activity.transactions ?? "—"}</b></div>
                  <div className="kv"><span className="muted">{t("pAge")}</span><b className="mono">{s.activity.age ?? "—"}</b></div>
                  <div className="kv"><span className="muted">{t("pMonths")}</span><b className="mono">{s.activity.months ?? "—"}</b></div>
                  {s.chains.length > 0 && <div className="kv"><span className="muted">{t("pChains")}</span><b className="mono">{s.chains.join(", ")}</b></div>}
                </section>
              </div>
              <aside style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                <section className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  <div className="row between"><b>{t("pSuggestions")}</b>{s.suggestions.length > 0 && <span className="tag y">{s.suggestions.length}</span>}</div>
                  {s.suggestions.length === 0 && <p className="muted" style={{ fontSize: 14 }}>{t("pNoSuggestions")}</p>}
                  {s.suggestions.map((g) => (
                    <Link key={`${g.campaignId}-${g.metric}`} href={`/campaign/?id=${g.campaignId}`} className="card flat" style={{ padding: "10px 14px" }}>
                      <b style={{ fontSize: 14 }}>{g.metric}</b>
                      <div className="muted" style={{ fontSize: 13 }}>{t("pHave")} <b className="mono" style={{ color: "var(--text)" }}>{g.have}</b> · {t("pNeed")} <b className="mono" style={{ color: "var(--text)" }}>{g.need}</b></div>
                    </Link>
                  ))}
                  <p className="muted" style={{ fontSize: 12 }}>{t("pSuggestionNote")}</p>
                </section>
                <Link href="/support/" className="muted" style={{ fontSize: 13, textDecoration: "underline" }}>{t("pReport")}</Link>
              </aside>
            </div>
          </>
        )}
      </main>
    </Shell>
  );
}
