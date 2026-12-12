"use client";

import { toCampaign, useCountdown, fmtTime, useLive } from "@finscope/app-core";
import type { CampaignSummary } from "@finscope/contracts";
import Link from "next/link";
import { useApp } from "../lib/app-context";
import { Icon } from "./icons";

/** One campaign in the list. The state it is in decides what it counts down to: the quiz opening, or the quiz closing. */
export function CampaignCard({ summary, hasTask = false }: { summary: CampaignSummary; hasTask?: boolean }) {
  const { t, lang } = useApp();
  // a holding campaign is open to anyone who holds enough: it is never shown as locked before they try
  const byHolding = summary.eligibility.rule === "holding";
  const live = useLive(summary.phase === "open" && (summary.eligibility.eligible || byHolding) && !summary.isOnboarding ? summary.id : null, 8_000);
  const c = toCampaign(summary, live.data, lang);
  const sec = useCountdown(c.endsInSec ?? c.startsInSec ?? 0, c.status !== "ended");
  const locked = !c.eligible && !(byHolding && !summary.joined) && c.status !== "ended";
  const won = c.result === "won";
  const missed = c.result === "missed";
  const last = c.status === "active" && c.slotsTotal > 0 && c.slotsLeft === 1;
  const slotCls = last || c.slotsLeft <= c.slotsTotal / 2 ? "" : "ok";
  const badge = won ? <span className="tag g">{t("won")}</span>
    : missed ? <span className="tag">{t("missed")}</span>
    : summary.outcome === "done" ? <span className="tag">{t("done")}</span>
    : summary.outcome === "disqualified" ? <span className="tag r">{t("disqualified")}</span>
    : locked ? <span className="tag">{t("closedCard")}</span>
    : last ? <span className="tag r">{t("lastSlot")}</span>
    : c.status === "upcoming" ? <span className="tag y">{t("upcoming")}</span>
    : c.status === "active" ? <span className="tag g">{t("surveyOpen")}</span>
    : c.segment ? <span className="tag g">{c.segment}</span> : null;

  const body = (
    <>
      <div className="row between">
        <div className="row"><div className="coin" style={{ background: summary.coverUrl ? `center / cover no-repeat url(${JSON.stringify(summary.coverUrl)})` : c.color }} /><div><b style={{ fontSize: 17 }}>{c.name}</b><div className="lbl">{c.cat}</div></div></div>
        {badge}
      </div>
      {summary.isOnboarding || locked ? (
        <p className="muted" style={{ marginTop: 16 }}>{c.blurb}</p>
      ) : (
        <div className="row between" style={{ marginTop: 16 }}>
          <div><div className="lbl">{t("reward")}</div><div className="prize" style={{ fontSize: 36 }}>${c.reward}</div></div>
          {c.status === "upcoming" && c.startsInSec !== undefined
            ? <div style={{ textAlign: "right" }}><div className="lbl">{t("opensIn")}</div><div className="mono" style={{ fontSize: 24, fontWeight: 700 }}>{fmtTime(sec)}</div></div>
            : c.slotsTotal > 0 && !locked && <span className={`slot ${slotCls}`}><b>{c.slotsLeft}</b><small>/ {c.slotsTotal} {t("slots")}</small></span>}
        </div>
      )}
      <hr className="rule" />
      {locked ? <p className="muted" style={{ fontSize: 13.5 }}>{t("lockedBody")}</p> : (
        <div className="row between">
          {c.status === "active" && c.endsInSec !== undefined ? <span className="timer">{t("closesIn")} {fmtTime(sec)}</span>
            : c.status === "upcoming" ? <span className="chip" style={{ cursor: "inherit" }}>{t("contentOpen")}</span>
            : <span />}
          {last ? <span className="btn y sm">{t("enterNow")}</span> : hasTask ? <span className="tag b">{t("taskTag")}</span> : <Icon name="next" />}
        </div>
      )}
    </>
  );
  const cls = `card ${locked || missed ? "flat" : ""}`;
  const style = won ? { background: "var(--green-soft)" } : locked ? { opacity: 0.8 } : undefined;
  return locked
    ? <div className={cls} style={style}>{body}</div>
    : <Link className={cls} style={style} href={`/campaign/?id=${c.id}`}>{body}</Link>;
}
