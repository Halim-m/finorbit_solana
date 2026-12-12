"use client";

import { useSession } from "@finscope/app-core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Logo } from "@/components/Logo";
import { Orbi } from "@/components/Orbi";
import { Icon } from "@/components/icons";
import { Turnstile } from "@/components/Turnstile";
import { useApp } from "@/lib/app-context";
import { errorKey } from "@/lib/errors";
import { WalletButton } from "@/components/WalletButton";
import { connectWallet, type Wallet } from "@/lib/wallet";

// Email codes need a mail server; the hackathon deploy has none, so the form shows only when the build says so.
const EMAIL_LOGIN = process.env.NEXT_PUBLIC_EMAIL_LOGIN === "true";

export default function Login() {
  const { t, lang, setLang } = useApp();
  const session = useSession();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [step, setStep] = useState<"email" | "code">("email");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wait, setWait] = useState(0);
  const [captcha, setCaptcha] = useState<string | null>(null);
  const codeRef = useRef<HTMLInputElement>(null);

  useEffect(() => { if (session.status === "signedIn") router.replace("/campaigns/"); }, [session.status, router]);
  useEffect(() => {
    if (wait <= 0) return;
    const id = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(id);
  }, [wait]);
  useEffect(() => { if (step === "code") codeRef.current?.focus(); }, [step]);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try { await work(); } catch (e) { setError(t(errorKey(e))); } finally { setBusy(false); }
  };

  const sendCode = () => run(async () => {
    await session.requestEmailCode(email.trim(), lang, captcha ?? undefined);
    setStep("code");
    setCode("");
    setWait(45);
  });
  const verify = () => run(async () => { await session.verifyEmailCode(email.trim(), code); });
  const wallet = (picked: Wallet) => run(async () => {
    const w = await connectWallet(picked);
    await session.signInWallet(w.address, w.sign, captcha ?? undefined);
  });

  const demo = () => run(async () => { await session.signInDemo(); });

  const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  return (
    <>
      <header className="top">
        <a className="brand" href="/" style={{ padding: 0 }}><Logo />{t("appName")}</a>
        <div className="spacer" />
        <button className="chip" onClick={() => setLang(lang === "tr" ? "en" : "tr")} aria-label={t("language")}>{lang.toUpperCase()} · {lang === "tr" ? "EN" : "TR"}</button>
      </header>
      <main className="wrap" style={{ maxWidth: 480, paddingTop: 48 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          {step === "email" ? (
            <>
              <div style={{ display: "flex", justifyContent: "center" }}><Orbi mood="idle" motion="bob" size={112} watch moon="slow" /></div>
              <div><h1 style={{ fontSize: 30 }}>{t("loginTitle")}</h1><p className="muted" style={{ marginTop: 6 }}>{t("loginSub")}</p></div>
              {EMAIL_LOGIN && (
                <>
                  <form onSubmit={(e) => { e.preventDefault(); if (validEmail && !busy) void sendCode(); }} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                    <label className="field"><span className="lbl">{t("email")}</span>
                      <input className="input" type="email" autoComplete="email" inputMode="email" placeholder="ornek@mail.com" value={email} onChange={(e) => setEmail(e.target.value)} />
                    </label>
                    <Turnstile onToken={setCaptcha} />
                    <button className="btn y lg block" disabled={!validEmail || busy}>{t("sendCode")}</button>
                  </form>
                  <p className="muted" style={{ fontSize: 13 }}>{t("codeHint")}</p>
                  <div className="divider"><span className="lbl">{t("or")}</span></div>
                </>
              )}
              <WalletButton className={EMAIL_LOGIN ? "btn lg block" : "btn y lg block"} onPick={wallet} disabled={busy}><Icon name="wallet" />{t("walletContinue")}</WalletButton>
              <button className="btn lg block" onClick={() => void demo()} disabled={busy}>{t("demoContinue")}</button>
              <p className="muted" style={{ fontSize: 13 }}>{t("demoHint")}</p>
              <div className="row" style={{ gap: 10 }}>
                <button className="btn off block" disabled>{t("googleSoon")}</button>
                <button className="btn off block" disabled>{t("appleSoon")}</button>
              </div>
            </>
          ) : (
            <>
              <button className="iconbtn" onClick={() => { setStep("email"); setError(null); }} aria-label={t("back")}><Icon name="back" /></button>
              <div><h1>{t("enterCode")}</h1><p className="muted" style={{ marginTop: 8 }}>{email.trim()} {t("codeSentTo")}</p></div>
              <form onSubmit={(e) => { e.preventDefault(); if (code.length === 6 && !busy) void verify(); }} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                <input ref={codeRef} className="input" style={{ height: 68, fontSize: 30, letterSpacing: "0.5em", textAlign: "center" }} inputMode="numeric" autoComplete="one-time-code" maxLength={6} aria-label={t("enterCode")}
                  value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="••••••" />
                <button className="btn y lg block" disabled={code.length !== 6 || busy}>{t("signIn")}</button>
              </form>
              <div className="row between">
                <span className="muted" style={{ fontSize: 14 }}>{t("noCode")}</span>
                <button className="btn sm" disabled={wait > 0 || busy} onClick={sendCode}>{t("resend")}{wait > 0 ? ` · 0:${String(wait).padStart(2, "0")}` : ""}</button>
              </div>
              <div className="notice info" style={{ fontSize: 13.5 }}>{t("codeAttempts")}</div>
            </>
          )}
          {error && <div className="err" role="alert">{error}</div>}
          <p className="muted" style={{ fontSize: 12.5, textAlign: "center" }}>
            {t("agree")} <Link href="/legal/terms/"><u>{t("terms")}</u></Link> · <Link href="/legal/privacy/"><u>{t("privacy")}</u></Link> · <Link href="/legal/rules/"><u>{t("rules")}</u></Link>
          </p>
        </div>
      </main>
    </>
  );
}
