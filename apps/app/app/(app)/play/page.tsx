"use client";

import { AnswerResult, QuestionView } from "@finscope/contracts";
import { ApiError, fmtClock, toCampaign, useCampaign, useLive, useSession, useTasks } from "@finscope/app-core";
import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Busy } from "@/components/Busy";
import { Icon } from "@/components/icons";
import { Shell } from "@/components/Shell";
import { Orbi, type Mood } from "@/components/Orbi";
import { useApp } from "@/lib/app-context";
import { errorKey } from "@/lib/errors";

type Phase = "gate" | "intro" | "starting" | "countdown" | "loading" | "answering" | "sending" | "ok" | "wrong" | "locked" | "secured" | "toolate" | "done" | "error";
const mono = () => performance.now();

function Play() {
  const { t, lang } = useApp();
  const id = Number(useSearchParams().get("id")) || null;
  const session = useSession();
  const { client } = session;
  const router = useRouter();
  const qc = useQueryClient();
  const camp = useCampaign(id);
  const live = useLive(id, 3_000);
  const myTasks = (useTasks().data?.tasks ?? []).filter((x) => x.campaignId === id);
  const c = camp.data ? toCampaign(camp.data, live.data, lang) : null;

  const [question, setQuestion] = useState<QuestionView | null>(null);
  const [sel, setSel] = useState<number | null>(null);
  const [phase, setPhase] = useState<Phase>("gate");
  const [agreed, setAgreed] = useState(false);
  const [count, setCount] = useState(3);
  const [lockEnds, setLockEnds] = useState(0);
  const [lockSec, setLockSec] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  const lockFor = useCallback((ms: number) => {
    setLockEnds(mono() + ms);
    setLockSec(Math.ceil(ms / 1000));
    setPhase("locked");
  }, []);

  const load = useCallback(async () => {
    if (id === null) return;
    try {
      const q = await client.request("GET", `/campaigns/${id}/question`, { schema: QuestionView });
      if (!alive.current) return;
      setQuestion(q);
      setSel(null);
      if (q.lockedForMs > 0) lockFor(q.lockedForMs);
      else setPhase("answering");
    } catch (e) {
      if (!alive.current) return;
      if (e instanceof ApiError && e.code === "already_finished") { setPhase("done"); return; }
      setErrorMsg(t(errorKey(e)));
      setPhase("error");
    }
  }, [client, id, lockFor, t]);

  // someone who already joined (a reload, a lock that ended) resumes straight into the questions; a new arrival reads the rules first
  const decided = useRef(false);
  useEffect(() => {
    if (decided.current || !camp.data) return;
    decided.current = true;
    if (camp.data.joined) { setPhase("loading"); void load(); } else setPhase("intro");
  }, [camp.data, load]);

  const start = async () => {
    if (id === null) return;
    setPhase("starting");
    try {
      await client.request("POST", `/campaigns/${id}/join`);
      if (!alive.current) return;
      setCount(3);
      setPhase("countdown");
    } catch (e) {
      if (!alive.current) return;
      setErrorMsg(e instanceof ApiError && e.code === "not_eligible" ? t(camp.data?.eligibility.rule === "holding" ? "holdLocked" : "lockedBody") : t(errorKey(e)));
      setPhase("error");
    }
  };

  useEffect(() => {
    if (phase !== "countdown") return;
    if (count <= 0) { setPhase("loading"); void load(); return; }
    const id2 = setTimeout(() => setCount((n) => n - 1), 800);
    return () => clearTimeout(id2);
  }, [phase, count, load]);

  useEffect(() => {
    if (phase !== "locked") return;
    const tick = setInterval(() => {
      const left = Math.max(0, Math.ceil((lockEnds - mono()) / 1000));
      setLockSec(left);
      if (left === 0) { clearInterval(tick); void load(); }
    }, 250);
    return () => clearInterval(tick);
  }, [phase, lockEnds, load]);

  const finish = (r: AnswerResult) => {
    void qc.invalidateQueries({ queryKey: ["campaigns"] });
    void qc.invalidateQueries({ queryKey: ["earnings"] });
    void qc.invalidateQueries({ queryKey: ["tasks"] });
    void session.refreshProfile();
    setPhase(r.outcome === "won" ? "secured" : r.outcome === "full" ? "toolate" : "done");
  };

  const submit = async () => {
    if (sel === null || !question || phase !== "answering" || id === null) return;
    setPhase("sending");
    try {
      const r = await client.request("POST", `/campaigns/${id}/answers`, {
        body: { questionId: question.id, option: sel, idemKey: crypto.randomUUID() },
        schema: AnswerResult,
      });
      if (!alive.current) return;
      if (r.correct) {
        setPhase("ok");
        setTimeout(() => { if (alive.current) { if (r.finished) finish(r); else void load(); } }, 800);
      } else {
        setPhase("wrong");
        setTimeout(() => { if (alive.current) lockFor(r.retryAfterMs); }, 1400);
      }
    } catch (e) {
      if (!alive.current) return;
      if (e instanceof ApiError && e.code === "locked_out" && e.retryAfterMs !== null) lockFor(e.retryAfterMs);
      else { setErrorMsg(t(errorKey(e))); setPhase("error"); }
    }
  };

  const keys = ["A", "B", "C", "D", "E", "F"];
  const slotsLeft = c?.slotsLeft ?? 0;
  const intro = !!camp.data?.isOnboarding;
  const back = id ? `/campaign/?id=${id}` : "/campaigns/";
  // a won reward (not the intro: finishing it opens the account, there is nothing to claim)
  const end = (mood: Mood, title: string, body: string, tone: "y" | "r" | "g", won = tone === "g" && !intro) => (
    <main style={{ maxWidth: 520, margin: "0 auto", padding: "56px 24px", display: "flex", flexDirection: "column", gap: 16, alignItems: "center", textAlign: "center" }}>
      <Orbi mood={mood} size={150} motion={mood === "sad" ? "none" : "bob"} />
      <span className={`tag ${tone}`} style={{ height: 32, padding: "0 16px" }}>{title}</span>
      {tone === "g" && c && c.reward > 0 && <div className="prize" style={{ color: "var(--green)", fontSize: 60 }}>${c.reward}</div>}
      {tone === "r" && <div className="prize" style={{ color: "var(--red)", fontSize: 48 }}>{t("zeroLeft")}</div>}
      <p style={{ fontWeight: 800, fontSize: 17, maxWidth: 340 }}>{body}</p>
      {tone === "r" && <span className="tag g">{t("contentDone")}</span>}
      {won && <Link href={`/steps/?id=${id}`} className="card flat" style={{ width: "100%", maxWidth: 320, padding: "12px 16px", textAlign: "left" }}><div className="row between"><b>{t("steps")}</b><span className="muted">›</span></div></Link>}
      {won && myTasks.length > 0 && <Link href="/tasks/" className="card flat" style={{ width: "100%", maxWidth: 320, padding: "12px 16px", textAlign: "left" }}><div className="row between"><div><b>{t("taskOpen")}</b><div className="muted" style={{ fontSize: 13 }}>+${myTasks[0]!.bonus}</div></div><span className="tag b">{t("taskTag")}</span></div></Link>}
      <div style={{ display: "flex", flexDirection: "column", gap: 10, width: "100%", maxWidth: 320, marginTop: 6 }}>
        {won && <Link className="btn y lg block" href="/wallet/">{t("viewWallet")}</Link>}
        <Link className={`btn lg block ${won ? "" : "y"}`} href="/campaigns/">{tone === "r" ? t("browseOther") : t("backToCampaigns")}</Link>
      </div>
    </main>
  );

  if (phase === "secured") return end("money", t("secured"), t("securedBody"), "g");
  if (phase === "toolate") return end("sad", t("toLate"), t("toLateBody"), "r");
  if (phase === "done") return end("happy", intro ? t("accountOpen") : t("finished"), intro ? t("accountOpenBody") : t("finishedBody"), intro ? "g" : "y");
  if (phase === "gate" && !camp.isError) return <Busy />;

  if (phase === "countdown") {
    return (
      <main style={{ minHeight: "80vh", display: "grid", placeItems: "center", textAlign: "center", padding: 24 }}>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 16 }}>
          <Orbi mood="excited" size={150} motion="bob" />
          <div style={{ width: 110, height: 110, borderRadius: "50%", background: "var(--yellow)", color: "var(--on-yellow)", border: "var(--b) solid var(--bd)", boxShadow: "var(--hard)", display: "grid", placeItems: "center" }} aria-live="assertive"><span className="mono" style={{ fontSize: 64, lineHeight: 1 }}>{Math.max(1, count)}</span></div>
          <h1>{t("getReady")}</h1>
          <p className="muted" style={{ maxWidth: 260 }}>{t("getReadyBody")}</p>
        </div>
      </main>
    );
  }

  const answering = phase === "answering" || phase === "sending" || phase === "ok" || phase === "wrong";
  const headMood: Mood = phase === "ok" ? "happy" : phase === "wrong" || phase === "locked" ? "worried" : "idle";
  return (
    <>
      <header className="top" style={{ gap: 14 }}>
        <Link className="iconbtn" href={back} aria-label={t("close")}><Icon name="x" /></Link>
        <div className="spacer" />
        {phase !== "intro" && phase !== "starting" && <Orbi mood={headMood} size={38} />}
        {c && c.reward > 0 && <div><div className="lbl" style={{ fontSize: 10 }}>{t("reward")}</div><b className="mono" style={{ fontSize: 18 }}>${c.reward}</b></div>}
        <div className="spacer" />
        {c && c.slotsTotal > 0 && <span className="slot" aria-live="polite"><b>{slotsLeft}</b><small>/ {c.slotsTotal} {t("slots")}</small></span>}
      </header>
      <main style={{ maxWidth: 720, margin: "0 auto", padding: "22px 20px 60px", display: "flex", flexDirection: "column", gap: 20 }}>
        {(phase === "intro" || phase === "starting") && (
          <>
            <div><div className="lbl">{c?.name}</div><h1 style={{ marginTop: 4 }}>{t("beforeStart")}</h1></div>
            <div className="card flat" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              {/* the intro has no reward and no quota: only the answering rules apply to it */}
              {([["rule1t", "rule1", "✓"], ["rule2t", "rule2", "!"], ...(intro ? [] : [["rule3t", "rule3", "1"], ["rule4t", "rule4", "∞"]] as const)] as const).map(([h, b, n]) => (
                <div className="row" key={h} style={{ alignItems: "flex-start" }}>
                  <span className="mono" style={{ width: 36, height: 36, borderRadius: 10, border: "2px solid var(--bd)", background: "var(--yellow-soft)", display: "grid", placeItems: "center", flex: "none" }}>{n}</span>
                  <div><b>{t(h)}</b><div className="muted" style={{ fontSize: 13.5 }}>{t(b)}</div></div>
                </div>
              ))}
            </div>
            {!intro && <div className="notice"><span style={{ fontSize: 13.5 }}>{t("tipContent")}</span></div>}
            {!intro && <Link href={back} className="muted" style={{ textAlign: "center", textDecoration: "underline" }}>{t("backToContent")}</Link>}
            <label className="row" style={{ gap: 10, cursor: "pointer" }}>
              <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} style={{ width: 22, height: 22, accentColor: "var(--yellow)" }} />
              <span style={{ fontSize: 14 }}>{t("readRules")}</span>
            </label>
            <button className={`btn lg block ${agreed ? "y" : "off"}`} disabled={!agreed || phase === "starting"} onClick={start}>{t("startQuiz")}</button>
          </>
        )}
        {question && answering && <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={question.total} aria-valuenow={question.index}><span style={{ width: `${(question.index / question.total) * 100}%` }} /></div>}
        {phase === "loading" && <Busy />}
        {phase === "error" && (
          <div className="empty"><h3>{t("connLost")}</h3><p className="muted">{errorMsg ?? t("somethingWrong")}</p>
            <button className="btn y" onClick={() => { setPhase("loading"); void load(); }}>{t("tryAgain")}</button>
            <Link className="btn" href="/campaigns/">{t("backToCampaigns")}</Link></div>
        )}
        {question && answering && (
          <>
            <div className="lbl">{t("question")} {question.index + 1} / {question.total}{phase === "wrong" && <span style={{ color: "var(--red)" }}> · {t("wrongTitle")}</span>}</div>
            <h1 style={{ fontSize: "clamp(24px, 4vw, 34px)", lineHeight: 1.2 }}>{question.prompt[lang]}</h1>
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }} role="radiogroup">
              {question.options.map((o, i) => (
                <button key={i} role="radio" aria-checked={sel === i} className={`opt ${phase === "wrong" && sel === i ? "wrong" : phase === "ok" && sel === i ? "right" : sel === i ? "sel" : ""}`} disabled={phase !== "answering"} onClick={() => setSel(i)}><i>{keys[i]}</i><span style={{ flex: 1 }}>{o[lang]}</span>{phase === "wrong" && sel === i && <Icon name="x" />}{phase === "ok" && sel === i && <Icon name="check" />}</button>
              ))}
            </div>
            {phase === "wrong" ? (
              <>
                <div className="notice err"><Icon name="alert" /><span style={{ fontSize: 13.5 }}>{t("noAnswerShown")}</span></div>
                <div className="btn lg block" style={{ background: "var(--red)", color: "var(--on-yellow)", boxShadow: "none" }} role="status">{t("wrongPenaltyBtn")}</div>
              </>
            ) : phase === "ok" ? <div className="notice ok" role="status"><b>{t("correct")}</b></div>
              : <button className={`btn lg block ${sel === null ? "off" : "y"}`} disabled={sel === null || phase === "sending"} onClick={submit}>{sel === null ? t("pickAnswer") : t("sendAnswer")}</button>}
          </>
        )}
        {phase === "locked" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 14, alignItems: "center" }}>
            <Orbi mood="worried" size={104} motion="shake" />
            <div className="card" style={{ background: "var(--red-soft)", textAlign: "center", width: "100%" }} role="status">
              <div className="lbl" style={{ color: "var(--red)" }}>{t("wrongTitle")}</div>
              <div className="mono" style={{ fontSize: 54, fontWeight: 700, color: "var(--red)", margin: "6px 0" }}>{fmtClock(lockSec)}</div>
              <p style={{ fontWeight: 800 }}>{t("wrongBody")}</p>
            </div>
            {c && c.slotsTotal > 0 && <div className="notice err" style={{ width: "100%", justifyContent: "space-between" }}><span className="lbl" style={{ color: "var(--red)" }}>{t("othersCanTake")}</span><b className="mono" style={{ color: "var(--red)" }}>{slotsLeft} {t("left")}</b></div>}
            {!intro && <div className="card flat" style={{ width: "100%", padding: "12px 16px" }}><div className="row between"><div><b>{t("whileWaiting")}</b><div className="muted" style={{ fontSize: 13 }}>{t("waitHint")}</div></div><Link className="btn sm" href={back} target="_blank">{t("contentTitle")}</Link></div></div>}
            <button className="btn lg block" disabled>{fmtClock(lockSec)} {t("resumeAfter")}</button>
          </div>
        )}
      </main>
    </>
  );
}

export default function PlayPage() {
  return <Shell bare><Suspense><Play /></Suspense></Shell>;
}
