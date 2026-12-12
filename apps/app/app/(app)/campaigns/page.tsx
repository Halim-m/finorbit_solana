"use client";

import { useCampaigns, useEarnings, useNotifications, useTasks } from "@finscope/app-core";
import Link from "next/link";
import { useState } from "react";
import { Busy } from "@/components/Busy";
import { CampaignCard } from "@/components/CampaignCard";
import { TrendingStrip } from "@/components/Market";
import { Shell } from "@/components/Shell";
import { ConnectPrompt } from "@/components/SocialLinks";
import { useApp } from "@/lib/app-context";

type Tab = "open" | "upcoming" | "closed";
const fmt = (n: string) => Number(n).toLocaleString("tr-TR", { maximumFractionDigits: 2 });

export default function Campaigns() {
  const { t } = useApp();
  const q = useCampaigns();
  const earnings = useEarnings();
  const notes = useNotifications();
  const taskCampaigns = new Set((useTasks().data?.tasks ?? []).map((x) => x.campaignId));
  const unread = notes.data?.unread ?? 0;
  const [tab, setTab] = useState<Tab>("open");
  const all = (q.data?.campaigns ?? []).filter((c) => !(c.isOnboarding && c.phase !== "open"));
  const list = all.filter((c) => c.phase === tab);
  const sorted = [...list].sort((a, b) => Number(b.eligibility.eligible) - Number(a.eligibility.eligible));
  const tabs: [Tab, string][] = [["open", t("active")], ["upcoming", t("upcoming")], ["closed", t("ended")]];
  const e = earnings.data;
  const activeCount = all.filter((c) => c.phase === "open" && c.eligibility.eligible && !c.outcome).length;
  return (
    <Shell>
      <main className="wrap">
        <div className="row between" style={{ marginBottom: 20, flexWrap: "wrap", gap: 14 }}>
          <div><h1>{t("campaigns")}</h1><p className="muted" style={{ marginTop: 6 }}>{t("campaignsSub")}</p></div>
          <div className="row">
          <Link href="/notifications/" className="iconbtn" aria-label={t("notifications")} style={{ position: "relative" }}>
            <svg className="i" viewBox="0 0 24 24"><path d="M6 17V11a6 6 0 1112 0v6l2 2H4zM10 21h4" /></svg>
            {unread > 0 && <span style={{ position: "absolute", top: -5, right: -5, width: 14, height: 14, borderRadius: "50%", background: "var(--red)", border: "2px solid var(--paper)" }} />}
          </Link>
          <div className="seg" role="tablist">
            {tabs.map(([k, label]) => (
              <span key={k} role="tab" tabIndex={0} aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => setTab(k)} onKeyDown={(ev) => ev.key === "Enter" && setTab(k)} style={{ cursor: "pointer" }}>{label}</span>
            ))}
          </div>
          </div>
        </div>
        <ConnectPrompt />
        {e && (
          <div className="stats">
            <div className="card flat stat"><div className="lbl">{t("totalEarned")}</div><div className="mono v">${fmt(e.total)}</div></div>
            <div className="card flat stat"><div className="lbl">{t("withdrawable")}</div><div className="mono v" style={{ color: "var(--green)" }}>${fmt(e.claimable)}</div></div>
            <div className="card flat stat"><div className="lbl">{t("activeCampaigns")}</div><div className="mono v">{activeCount}</div></div>
          </div>
        )}
        {tab === "open" && <TrendingStrip />}
        {q.isError && <div className="err" role="alert">{t("offline")} <button className="btn sm" onClick={() => q.refetch()}>{t("tryAgain")}</button></div>}
        {q.isLoading && (
          <>
            <Busy label={t("loadingCampaigns")} />
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(min(100%,340px),1fr))", gap: 22 }}><div className="skel" /><div className="skel" /></div>
          </>
        )}
        {q.data && sorted.length === 0 && (
          <div className="empty"><h3>{t("noCampaigns")}</h3><p className="muted">{t("noCampaignsBody")}</p></div>
        )}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(min(100%,340px),1fr))", gap: 22 }}>
          {sorted.map((c) => <CampaignCard key={c.id} summary={c} hasTask={taskCampaigns.has(c.id)} />)}
        </div>
      </main>
    </Shell>
  );
}
