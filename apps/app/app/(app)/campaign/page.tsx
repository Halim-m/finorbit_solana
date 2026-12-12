"use client";

import { fmtTime, toCampaign, useCampaign, useCampaignMarket, useCountdown, useLive, useTasks } from "@finscope/app-core";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { Busy } from "@/components/Busy";
import { Icon } from "@/components/icons";
import { HealthCard, HoldingPanel, MarketCard } from "@/components/Market";
import { Shell } from "@/components/Shell";
import { useApp } from "@/lib/app-context";

function Detail() {
  const { t, lang } = useApp();
  const id = Number(useSearchParams().get("id")) || null;
  const q = useCampaign(id);
  const router = useRouter();
  const live = useLive(q.data && q.data.phase === "open" && !q.data.isOnboarding ? id : null);
  const c = q.data ? toCampaign(q.data, live.data, lang) : null;
  const sec = useCountdown(c?.endsInSec ?? c?.startsInSec ?? 0, !!c && c.status !== "ended");
  const [tab, setTab] = useState(0);
  const myTasks = (useTasks().data?.tasks ?? []).filter((x) => x.campaignId === id);
  const market = useCampaignMarket(q.data && !q.data.isOnboarding ? id : null);

  if (q.isError) return <main className="wrap"><div className="empty"><h3>{t("somethingWrong")}</h3><Link className="btn y" href="/campaigns/">{t("backToCampaigns")}</Link></div></main>;
  if (!c || !q.data) return <main className="wrap"><Busy /></main>;

  const sections = q.data.content ?? [];
  const cur = sections[Math.min(tab, Math.max(0, sections.length - 1))];
  // a holding campaign lets anyone try to join: the server values their holding then and either lets them in or says why
  const byHolding = q.data.eligibility.rule === "holding";
  const canTry = c.eligible || (byHolding && !q.data.joined);
  const open = c.status === "active" && canTry && !q.data.outcome;
  const upcoming = c.status === "upcoming";
  const intro = q.data.isOnboarding;
  return (
    <main className="wrap">
      <div className="row between" style={{ marginBottom: 16 }}>
        <Link className="row" href="/campaigns/" style={{ fontWeight: 900 }}><Icon name="back" />{t("campaigns")}</Link>
        {upcoming ? <span className="tag"><Icon name="lock" size={14} />{t("surveyLocked")}</span> : open ? <span className="tag g">{t("surveyOpen")}</span> : null}
      </div>
      <div className="split">
        <div style={{ display: "flex", flexDirection: "column", gap: 16, minWidth: 0 }}>
          <div className="row" style={{ gap: 14 }}>
            <div className="coin" style={{ width: 56, height: 56, borderRadius: 16, background: q.data.coverUrl ? `center / cover no-repeat url(${JSON.stringify(q.data.coverUrl)})` : c.color }} />
            <div><h1>{c.name}</h1><div className="lbl" style={{ marginTop: 4 }}>{c.cat}</div></div>
          </div>
          {q.data.videoUrl && <video src={q.data.videoUrl} controls playsInline poster={q.data.coverUrl ?? undefined} style={{ width: "100%", maxHeight: 360, background: "#14130e", borderRadius: "var(--r)", border: "var(--b) solid var(--bd)", boxShadow: "var(--hard)" }} />}
          {!q.data.videoUrl && q.data.coverUrl && <img src={q.data.coverUrl} alt="" style={{ width: "100%", maxHeight: 300, objectFit: "cover", borderRadius: "var(--r)", border: "var(--b) solid var(--bd)" }} />}
          {c.blurb && <p style={{ fontWeight: 800, fontSize: 17 }}>{c.blurb}</p>}
          {sections.length > 0 && (
            <>
              <p className="muted" style={{ fontSize: 13 }}>{t("contentHint")}</p>
              {sections.length > 1 && (
                <div style={{ display: "flex", gap: 8, overflowX: "auto", paddingBottom: 4 }} role="tablist">
                  {sections.map((s, i) => <button key={i} role="tab" aria-selected={tab === i} className={`chip ${tab === i ? "on" : ""}`} onClick={() => setTab(i)}>{i + 1} {s.title[lang]}</button>)}
                </div>
              )}
              {cur && (
                <section className="card flat" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  <h2>{cur.title[lang]}</h2>
                  {cur.videoUrl && <video src={cur.videoUrl} controls playsInline style={{ width: "100%", borderRadius: 12, background: "#14130e" }} />}
                  {cur.imageUrl && <img src={cur.imageUrl} alt="" style={{ width: "100%", borderRadius: 12 }} />}
                  <p style={{ fontWeight: 700, whiteSpace: "pre-line", color: "var(--text2)" }}>{cur.body[lang]}</p>
                </section>
              )}
            </>
          )}
        </div>
        <aside style={{ display: "flex", flexDirection: "column", gap: 14, position: "sticky", top: 20 }}>
          {!intro && (
            <div className="card" style={upcoming ? { background: "var(--yellow-soft)" } : undefined}>
              <div className="row between"><span className="lbl">{t("potentialReward")}</span>{c.eligible ? <span className="tag g">✓ {t("eligible")}{c.segment ? ` · ${c.segment}` : ""}</span> : byHolding ? <span className="tag y">{c.segment}</span> : <span className="tag">{t("closedCard")}</span>}</div>
              <div className="prize" style={{ fontSize: 52, margin: "10px 0 6px" }}>${c.reward}</div>
              {c.slotsTotal > 0 && (
                <div className="row between" style={{ marginTop: 6 }}><span className="lbl">{t("quota")}</span>
                  <span className="row"><span className="dots" aria-hidden>{Array.from({ length: Math.min(c.slotsTotal, 12) }, (_, i) => <i key={i} className={i < c.slotsTotal - c.slotsLeft ? "f" : ""} />)}</span><b className="mono">{c.slotsTotal - c.slotsLeft}/{c.slotsTotal}</b></span></div>
              )}
              <hr className="rule" />
              {upcoming && c.startsInSec !== undefined && <><div className="lbl">{t("opensIn")}</div><div className="mono" style={{ fontSize: 34, fontWeight: 700, margin: "4px 0 6px" }}>{fmtTime(sec)}</div><p className="muted" style={{ fontSize: 13 }}>{t("surveyOpensAt")}</p></>}
              {c.status === "active" && c.endsInSec !== undefined && <div className="row between"><span className="timer">{t("closesIn")} {fmtTime(sec)}</span>{c.slotsTotal > 0 && <span className="slot"><b>{c.slotsLeft}</b><small>/ {c.slotsTotal} {t("slots")}</small></span>}</div>}
            </div>
          )}
          {myTasks.length > 0 && <Link href="/tasks/" className="card" style={{ padding: "14px 16px", background: "var(--blue-soft)" }}><div className="row between"><div><b>{t("taskOpen")}</b><div className="muted" style={{ fontSize: 13 }}>{myTasks[0]!.title[lang]} · +${myTasks[0]!.bonus}</div></div><span className="tag b">{t("taskTag")}</span></div></Link>}
          {open && <button className="btn y lg block" onClick={() => router.push(`/play/?id=${c.id}`)}>{intro ? t("startIntroQuiz") : `${t("goSurvey")}${c.reward ? ` · $${c.reward}` : ""}`}</button>}
          {upcoming && <button className="btn lg block" disabled><Icon name="lock" />{t("surveyLocked")} · {fmtTime(sec)}</button>}
          {!intro && id !== null && <MarketCard campaignId={id} />}
          {!intro && id !== null && <HealthCard campaignId={id} />}
          {byHolding && <HoldingPanel summary={q.data} symbol={market.data?.symbol ?? ""} />}
          {!canTry && c.status !== "ended" && <div className="notice"><span style={{ fontSize: 13.5 }}>{t("lockedBody")}</span></div>}
          {!intro && (
            <div className="card flat" style={{ padding: "14px 16px", display: "flex", flexDirection: "column", gap: 10 }}>
              <div className="lbl">{t("howItWorks")}</div>
              {(["how1", "how2", "how3"] as const).map((k, i) => <div key={k} className="step"><span className={`snum ${i === 0 ? "cur" : ""}`}>{i + 1}</span><span style={{ fontSize: 14 }}>{t(k)}</span></div>)}
            </div>
          )}
          {!intro && <p className="muted" style={{ fontSize: 12 }}>{t("footerNote")}</p>}
          {!intro && <Link href="/support/" className="muted" style={{ fontSize: 13, textDecoration: "underline" }}>{t("wrongData")}</Link>}
        </aside>
      </div>
    </main>
  );
}

export default function CampaignPage() {
  return <Shell><Suspense><Detail /></Suspense></Shell>;
}
