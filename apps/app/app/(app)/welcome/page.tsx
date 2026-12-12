"use client";

import { ApiError, useCampaign, useCampaigns, useSession } from "@finscope/app-core";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Busy } from "@/components/Busy";
import { Shell } from "@/components/Shell";
import { Orbi } from "@/components/Orbi";
import { useApp } from "@/lib/app-context";
import { errorKey } from "@/lib/errors";

/** First sign-in: the intro campaign's content one block at a time, then its quiz. Everything else opens afterwards. */
export default function Welcome() {
  const { t, lang } = useApp();
  const session = useSession();
  const router = useRouter();
  const list = useCampaigns();
  const intro = list.data?.campaigns.find((c) => c.isOnboarding);
  const detail = useCampaign(intro?.id ?? null);
  const [i, setI] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { if (session.profile?.onboarded) router.replace("/campaigns/"); }, [session.profile, router]);

  const sections = detail.data?.content ?? [];
  const steps = sections.length + 1; // the blocks, then the quiz call
  const last = i >= sections.length;
  const start = async () => {
    if (!intro) return;
    setBusy(true);
    setError(null);
    try {
      await session.client.request("POST", `/campaigns/${intro.id}/join`);
      router.push(`/play/?id=${intro.id}`);
    } catch (e) {
      setBusy(false);
      setError(e instanceof ApiError && e.code === "already_finished" ? t("finishedBody") : t(errorKey(e)));
    }
  };

  return (
    <Shell bare>
      <header className="top"><div className="brand" style={{ padding: 0 }}>{t("appName")}</div><div className="spacer" /><span className="lbl">{t("intro")} {Math.min(i + 1, steps)} / {steps}</span></header>
      <main className="wrap" style={{ maxWidth: 640, display: "flex", flexDirection: "column", gap: 20 }}>
        <div className="progress"><span style={{ width: `${((i + 1) / steps) * 100}%` }} /></div>
        {list.isError && <div className="err" role="alert">{t("offline")}</div>}
        {(list.isLoading || detail.isLoading) && <Busy />}
        {intro && !last && sections[i] && (
          <>
            {sections[i]!.videoUrl && <video src={sections[i]!.videoUrl} controls playsInline style={{ width: "100%", borderRadius: "var(--r)", border: "var(--b) solid var(--bd)" }} />}
            {sections[i]!.imageUrl && <img src={sections[i]!.imageUrl} alt="" style={{ width: "100%", borderRadius: "var(--r)", border: "var(--b) solid var(--bd)" }} />}
            <h1>{sections[i]!.title[lang]}</h1>
            <p style={{ fontWeight: 700, fontSize: 17, whiteSpace: "pre-line" }}>{sections[i]!.body[lang]}</p>
            <button className="btn y lg block" onClick={() => setI(i + 1)}>{t("continue")}</button>
          </>
        )}
        {intro && last && (
          <>
            <div style={{ display: "flex", justifyContent: "center" }}><Orbi mood="excited" motion="bob" size={130} /></div>
            <h1>{intro.title[lang]}</h1>
            <p className="muted">{t("introGate")}</p>
            <button className="btn y lg block" disabled={busy} onClick={start}>{t("startIntroQuiz")}</button>
          </>
        )}
        {!list.isLoading && !intro && !list.isError && (
          <>
            <h1>{t("welcomeTitle")}</h1>
            <button className="btn y lg block" onClick={() => session.refreshProfile().then(() => router.replace("/campaigns/"))}>{t("continue")}</button>
          </>
        )}
        {error && <div className="err" role="alert">{error}</div>}
      </main>
    </Shell>
  );
}
