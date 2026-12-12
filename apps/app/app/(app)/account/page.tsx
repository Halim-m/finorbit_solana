"use client";

import { ApiError, useEarnings, useSession } from "@finscope/app-core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Shell } from "@/components/Shell";
import { SocialLinks } from "@/components/SocialLinks";
import { Turnstile } from "@/components/Turnstile";
import { useApp, type ThemeMode } from "@/lib/app-context";
import { errorKey } from "@/lib/errors";

const METHOD: Record<string, string> = { email: "E-posta / Email", wallet: "Cüzdan / Wallet", google: "Google", apple: "Apple", dev: "Dev", admin: "Admin" };

export default function Account() {
  const { t, lang, setLang, themeMode, setThemeMode } = useApp();
  const session = useSession();
  const router = useRouter();
  const p = session.profile;
  const [nick, setNick] = useState("");
  const [email, setEmail] = useState("");
  // a challenge token works once: after each code request the widget is mounted afresh for the next one
  const [captcha, setCaptcha] = useState<string | null>(null);
  const [captchaRound, setCaptchaRound] = useState(0);
  const askCode = async () => {
    try {
      await session.client.request("POST", "/me/email/request", { body: { email: email.trim(), locale: lang, ...(captcha ? { captchaToken: captcha } : {}) } });
    } finally {
      setCaptcha(null);
      setCaptchaRound((n) => n + 1);
    }
  };
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [delOpen, setDelOpen] = useState(false);
  const [mergeStep, setMergeStep] = useState<"offer" | "code" | null>(null);
  const [mergeCode, setMergeCode] = useState("");
  const [delText, setDelText] = useState("");
  const earnings = useEarnings();
  const unclaimed = Number(earnings.data?.claimable ?? 0) > 0;

  useEffect(() => { if (p?.nickname !== undefined) setNick(p.nickname ?? ""); }, [p?.nickname]);

  const run = async (work: () => Promise<string | void>) => {
    setBusy(true);
    setMsg(null);
    try { const ok = await work(); if (ok) setMsg({ ok: true, text: ok }); } catch (e) { setMsg({ ok: false, text: t(errorKey(e)) }); } finally { setBusy(false); }
  };

  const saveNick = () => run(async () => {
    await session.client.request("PATCH", "/me", { body: { nickname: nick.trim() || null } });
    await session.refreshProfile();
    return t("saved");
  });
  const askEmail = () => run(async () => { await askCode(); setSent(true); });
  const verifyEmail = () => run(async () => {
    try {
      await session.client.request("POST", "/me/email/verify", { body: { email: email.trim(), code } });
    } catch (e) {
      // someone's other account: offer to bring it in instead of a dead end
      if (e instanceof ApiError && e.code === "email_taken") { setMergeStep("offer"); setCode(""); return; }
      throw e;
    }
    await session.refreshProfile();
    setSent(false); setCode(""); setEmail("");
    return t("saved");
  });
  const mergeAsk = () => run(async () => { await askCode(); setMergeStep("code"); });
  const mergeDo = () => run(async () => {
    await session.client.request("POST", "/me/merge", { body: { method: "email", email: email.trim(), code: mergeCode } });
    await session.refreshProfile();
    setMergeStep(null); setMergeCode(""); setSent(false); setEmail("");
    return t("merged");
  });
  const signOutAll = () => run(async () => { await session.client.request("POST", "/auth/logout-all"); await session.signOut(); router.replace("/login/"); });
  const remove = () => run(async () => {
    await session.client.request("DELETE", "/me");
    await session.signOut();
    router.replace("/login/");
  });

  const themes: [ThemeMode, string][] = [["system", t("themeSystem")], ["light", t("themeLight")], ["dark", t("themeDark")]];
  return (
    <Shell>
      <main className="wrap" style={{ maxWidth: 720, display: "flex", flexDirection: "column", gap: 22 }}>
        <h1>{t("settingsTitle")}</h1>
        {msg && <div className={msg.ok ? "note" : "err"} role="status">{msg.text}</div>}
        {mergeStep && (
          <section className="card" style={{ display: "flex", flexDirection: "column", gap: 12, background: "var(--blue-soft)" }}>
            <h2>{t("mergeTitle")}</h2>
            <p style={{ fontSize: 14 }}>{t("mergeEmailBody")}</p>
            {mergeStep === "offer" ? <><Turnstile key={captchaRound} onToken={setCaptcha} /><button className="btn y" disabled={busy} onClick={mergeAsk}>{t("mergeSendCode")}</button></> : (
              <div className="row" style={{ gap: 10 }}>
                <input className="input filled" style={{ flex: 1, letterSpacing: "0.4em" }} inputMode="numeric" maxLength={6} value={mergeCode} onChange={(e) => setMergeCode(e.target.value.replace(/\D/g, "").slice(0, 6))} aria-label={t("enterCode")} />
                <button className="btn y" disabled={busy || mergeCode.length !== 6} onClick={mergeDo}>{t("mergeConfirm")}</button>
              </div>
            )}
            <button className="btn sm" onClick={() => { setMergeStep(null); setMergeCode(""); }}>{t("cancel")}</button>
          </section>
        )}

        <section className="card">
          <h2 style={{ marginBottom: 10 }}>{t("signedInWith")}</h2>
          <p className="muted" style={{ marginBottom: 8 }}>{p?.email ?? "—"}</p>
          <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>{p?.providers.map((m) => <span key={m} className="tag">{METHOD[m] ?? m}</span>)}</div>
        </section>

        <section className="card flat">
          <h2 style={{ marginBottom: 6 }}>{t("alias")}</h2>
          <p className="muted" style={{ fontSize: 13.5, marginBottom: 12 }}>{t("aliasHint")}</p>
          <div className="row" style={{ gap: 10 }}>
            <input className="input filled" style={{ flex: 1 }} maxLength={24} value={nick} onChange={(e) => setNick(e.target.value)} aria-label={t("alias")} />
            <button className="btn" disabled={busy} onClick={saveNick}>{t("save")}</button>
          </div>
        </section>

        <section className="card flat" id="connected" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div><h2 style={{ marginBottom: 6 }}>{t("connectedAccounts")}</h2><p className="muted" style={{ fontSize: 13.5 }}>{t("connectedHint")}</p></div>
          <Suspense><SocialLinks returnTo="/account/" allowUnlink /></Suspense>
        </section>

        {p && !p.email && (
          <section className="card flat">
            <h2 style={{ marginBottom: 6 }}>{t("addEmail")}</h2>
            <p className="muted" style={{ fontSize: 13.5, marginBottom: 12 }}>{t("addEmailHint")}</p>
            {!sent ? (
              <>
              {!mergeStep && <Turnstile key={captchaRound} onToken={setCaptcha} />}
              <div className="row" style={{ gap: 10 }}>
                <input className="input filled" style={{ flex: 1 }} type="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} aria-label={t("email")} />
                <button className="btn" disabled={busy || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())} onClick={askEmail}>{t("sendCode")}</button>
              </div>
              </>
            ) : (
              <div className="row" style={{ gap: 10 }}>
                <input className="input filled" style={{ flex: 1, letterSpacing: "0.4em" }} inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} aria-label={t("enterCode")} />
                <button className="btn y" disabled={busy || code.length !== 6} onClick={verifyEmail}>{t("verifyAndAdd")}</button>
              </div>
            )}
          </section>
        )}

        <section className="card flat">
          <div className="row between" style={{ flexWrap: "wrap", gap: 12 }}>
            <b>{t("language")}</b>
            <div className="seg">{(["tr", "en"] as const).map((l) => <span key={l} className={lang === l ? "on" : ""} onClick={() => setLang(l)} role="button" tabIndex={0} onKeyDown={(e) => e.key === "Enter" && setLang(l)} style={{ cursor: "pointer" }}>{l.toUpperCase()}</span>)}</div>
          </div>
          <hr className="rule" />
          <div className="row between" style={{ flexWrap: "wrap", gap: 12 }}>
            <b>{t("theme")}</b>
            <div className="seg">{themes.map(([m, label]) => <span key={m} className={themeMode === m ? "on" : ""} onClick={() => setThemeMode(m)} role="button" tabIndex={0} onKeyDown={(e) => e.key === "Enter" && setThemeMode(m)} style={{ cursor: "pointer" }}>{label}</span>)}</div>
          </div>
        </section>

        <Link className="card flat row between" href="/exchanges/" style={{ padding: "14px 18px" }}><b>{t("exchanges")}</b><span className="muted">›</span></Link>
        <Link className="card flat row between" href="/support/" style={{ padding: "14px 18px" }}><b>{t("support")}</b><span className="muted">›</span></Link>

        <section className="row" style={{ gap: 10, flexWrap: "wrap" }}>
          <button className="btn" disabled={busy} onClick={async () => { await session.signOut(); router.replace("/login/"); }}>{t("signOut")}</button>
          <button className="btn" disabled={busy} onClick={signOutAll}>{t("signOutAll")}</button>
          <button className="btn danger" disabled={busy} onClick={() => setDelOpen(true)}>{t("deleteAccount")}</button>
        </section>
      </main>
      {delOpen && (
        <div className="sheet" role="dialog" aria-modal="true" aria-label={t("deleteAccount")}>
          <div className="card" style={{ display: "flex", flexDirection: "column", gap: 14, textAlign: "center", alignItems: "center" }}>
            <h2>{t("deleteTitle")}</h2>
            <p className="muted" style={{ fontSize: 14 }}>{t("deleteWhat")}</p>
            {unclaimed && <div className="notice err" style={{ textAlign: "left" }}><span style={{ fontSize: 13 }}><b>{t("unclaimedWarn")}</b></span></div>}
            <label className="field" style={{ width: "100%", textAlign: "left" }}><span className="lbl">{t("typeDelete")}</span>
              <input className="input filled" value={delText} onChange={(e) => setDelText(e.target.value)} autoCapitalize="characters" /></label>
            <button className="btn danger lg block" disabled={busy || delText.trim().toLocaleUpperCase(lang === "tr" ? "tr-TR" : "en-US") !== t("delWord")} onClick={remove}>{t("deleteAccount")}</button>
            <button className="btn y block" onClick={() => { setDelOpen(false); setDelText(""); }}>{t("keepAccount")}</button>
          </div>
        </div>
      )}
    </Shell>
  );
}
