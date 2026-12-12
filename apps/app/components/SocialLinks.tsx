"use client";

import { useSession, useSocial } from "@finscope/app-core";
import { SocialState, TelegramStartResponse, XStartResponse } from "@finscope/contracts";
import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useApp } from "../lib/app-context";
import { errorKey, xLinkErrorKey } from "../lib/errors";

type Provider = "telegram" | "x";

/**
 * Back from "Connect X": the API sent the browser to this page with `?x=linked` or `?x=error&reason=…`. Says how it
 * went once, then drops those two from the address so a reload does not say it again.
 */
function useXReturn(): { ok: boolean; text: string } | null {
  const { t } = useApp();
  const params = useSearchParams();
  const path = usePathname();
  const router = useRouter();
  const qc = useQueryClient();
  const [back, setBack] = useState<{ ok: boolean; text: string } | null>(null);
  const result = params.get("x");
  const reason = params.get("reason");
  useEffect(() => {
    if (!result) return;
    setBack(result === "linked" ? { ok: true, text: t("xLinkedNow") } : { ok: false, text: t(xLinkErrorKey(reason)) });
    void qc.invalidateQueries({ queryKey: ["social"] });
    const rest = new URLSearchParams(params.toString());
    rest.delete("x");
    rest.delete("reason");
    const q = rest.toString();
    router.replace(q ? `${path}?${q}` : path, { scroll: false });
  }, [result, reason, params, path, router, qc, t]);
  return back;
}

/**
 * Telegram and X, linked once per account and used by every campaign's reward steps. Telegram: the bot sends a code
 * to the Telegram account that opened it, typed here. X: "Sign in with X" on X's own page, back to `returnTo`.
 */
export function SocialLinks({ only, returnTo, needed = false, allowUnlink = false, onChange }: {
  only?: Provider[];
  /** this page, as a path of the app: X sends the browser back here */
  returnTo: string;
  /** a campaign step waits on these: an unlinked one says "link it first" */
  needed?: boolean;
  allowUnlink?: boolean;
  onChange?: () => void;
}) {
  const { t } = useApp();
  const { client } = useSession();
  const qc = useQueryClient();
  const q = useSocial();
  const xBack = useXReturn();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tgSent, setTgSent] = useState(false);
  const [tgCode, setTgCode] = useState("");
  const show = (p: Provider) => !only || only.includes(p);

  const run = async (work: () => Promise<void>) => {
    setBusy(true); setError(null);
    try { await work(); onChange?.(); } catch (e) { setError(t(errorKey(e))); } finally { setBusy(false); }
  };
  const update = (s: SocialState) => qc.setQueryData(["social"], s);

  const telegram = () => run(async () => {
    const r = await client.request("POST", "/social/telegram/start", { schema: TelegramStartResponse });
    window.open(r.url, "_blank", "noopener");
    setTgSent(true);
  });
  const telegramConfirm = () => run(async () => {
    update(await client.request("POST", "/social/telegram/confirm", { body: { code: tgCode }, schema: SocialState }));
    setTgSent(false); setTgCode("");
  });
  const xConnect = () => run(async () => {
    const r = await client.request("POST", "/social/x/start", { body: { returnTo }, schema: XStartResponse });
    window.location.assign(r.url);
  });
  const unlink = (p: Provider) => run(async () => { update(await client.request("DELETE", `/social/${p}`, { schema: SocialState })); });

  const s = q.data;
  const row = (p: Provider, label: string, linked: string | null, available: boolean, start: () => void, hint: string) => (
    <div className="row between" style={{ gap: 12 }}>
      <div><b>{label}</b><div className="muted" style={{ fontSize: 13 }}>{linked ?? (!available ? t("providerSoon") : needed ? t(p === "telegram" ? "needTelegram" : "needX") : hint)}</div></div>
      {linked
        ? allowUnlink && <button className="btn sm" disabled={busy} onClick={() => unlink(p)}>{t("unlink")}</button>
        : <button className="btn sm" disabled={busy || !available} onClick={start}>{available ? t(p === "telegram" ? "linkTelegram" : "linkX") : t("providerSoon")}</button>}
    </div>
  );

  return (
    <>
      {xBack && (xBack.ok ? <div className="notice ok" role="status"><b>{xBack.text}</b></div> : <div className="err" role="alert">{xBack.text}</div>)}
      {s && show("telegram") && row("telegram", "Telegram", s.telegram ? (s.telegramName ? `${t("linkedTelegram")}: ${s.telegramName}` : t("linkedTelegram")) : null, s.providers.telegram, telegram, t("telegramLinkHint"))}
      {s && show("telegram") && tgSent && !s.telegram && (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <p className="muted" style={{ fontSize: 13.5 }}>{t("telegramCodeHint")}</p>
          <div className="row" style={{ gap: 10 }}>
            <input className="input filled" style={{ flex: 1, letterSpacing: "0.4em" }} inputMode="numeric" maxLength={6} value={tgCode} onChange={(e) => setTgCode(e.target.value.replace(/\D/g, "").slice(0, 6))} aria-label={t("enterCode")} />
            <button className="btn sm y" disabled={busy || tgCode.length !== 6} onClick={telegramConfirm}>{t("confirm")}</button>
          </div>
        </div>
      )}
      {s && show("x") && row("x", "X", s.x ? `${t("linkedX")}: @${s.x}` : null, s.providers.x, xConnect, t("xLinkHint"))}
      {error && <div className="err" role="alert">{error}</div>}
    </>
  );
}

const LATER = "fs-connect-later";

/**
 * After signing in: a light, skippable nudge to link Telegram and X while one of them can be linked and is not.
 * "Later" is remembered on this device.
 */
export function ConnectPrompt() {
  const { t } = useApp();
  const q = useSocial();
  // hidden until the stored choice is read, so it never flashes on for someone who said "later"
  const [later, setLater] = useState(true);
  useEffect(() => { try { setLater(localStorage.getItem(LATER) === "1"); } catch { setLater(false); } }, []);
  const s = q.data;
  if (later || !s) return null;
  const missing = (s.providers.telegram && !s.telegram) || (s.providers.x && !s.x);
  if (!missing) return null;
  const dismiss = () => { setLater(true); try { localStorage.setItem(LATER, "1"); } catch { /* private mode: hidden for this visit only */ } };
  return (
    <div className="notice info" role="status" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 10, marginBottom: 16 }}>
      <span style={{ fontSize: 14 }}><b>{t("connectPrompt")}</b></span>
      <div className="row" style={{ gap: 8 }}>
        <Link className="btn sm y" href="/account/#connected">{t("connectNow")}</Link>
        <button className="btn sm" onClick={dismiss}>{t("later")}</button>
      </div>
    </div>
  );
}
