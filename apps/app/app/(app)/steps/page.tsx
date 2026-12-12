"use client";

import { useSession, useSteps } from "@finscope/app-core";
import { StepsView } from "@finscope/contracts";
import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { Busy } from "@/components/Busy";
import { Icon } from "@/components/icons";
import { Shell } from "@/components/Shell";
import { SocialLinks } from "@/components/SocialLinks";
import { useApp } from "@/lib/app-context";
import { errorKey } from "@/lib/errors";

function Steps() {
  const { t } = useApp();
  const id = Number(useSearchParams().get("id")) || null;
  const { client } = useSession();
  const qc = useQueryClient();
  const q = useSteps(id);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ["steps", id] });
  const run = async (work: () => Promise<void>) => { setBusy(true); setError(null); try { await work(); await refresh(); } catch (e) { setError(t(errorKey(e))); } finally { setBusy(false); } };
  const verify = () => run(async () => { const r = await client.request("POST", `/campaigns/${id}/steps/verify`, { schema: StepsView }); qc.setQueryData(["steps", id], r); void qc.invalidateQueries({ queryKey: ["earnings"] }); });

  const s = q.data;
  // Telegram and X are linked once per account (also on the account page); here only the ones these steps need
  const needs = s ? ([...new Set(s.requirements.map((r) => (r.kind === "telegram_join" ? "telegram" : "x")))] as ("telegram" | "x")[]) : [];
  return (
    <main className="wrap" style={{ maxWidth: 720, display: "flex", flexDirection: "column", gap: 16 }}>
      <Link className="row" href="/wallet/" style={{ fontWeight: 900 }}><Icon name="back" />{t("wallet")}</Link>
      <div><h1>{t("steps")}</h1><p className="muted" style={{ marginTop: 6 }}>{t("stepsIntro")}</p></div>
      {q.isLoading && <Busy />}
      {q.isError && <div className="err" role="alert">{t("notWinner")}</div>}
      {s && (
        <>
          {s.status === "verified" && <div className="notice ok"><b>{t("stepsVerified")}</b></div>}
          {s.status === "unavailable" && <div className="notice"><span>{t("stepsUnavailable")}</span></div>}
          <section className="card flat" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            {s.requirements.map((r, i) => (
              <div key={r.id} className="step"><span className={`snum ${r.done ? "done" : "cur"}`}>{r.done ? "✓" : i + 1}</span><div style={{ flex: 1 }}><b>{r.kind === "telegram_join" ? t("stepTelegram") : t("stepX")}</b><div className="muted mono" style={{ fontSize: 13 }}>@{r.target}</div></div>{r.done && <span className="tag g">✓</span>}</div>
            ))}
          </section>
          {needs.length > 0 && (
            <section className="card flat" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <SocialLinks only={needs} needed returnTo={`/steps/?id=${s.campaignId}`} onChange={() => void refresh()} />
            </section>
          )}
          {error && <div className="err" role="alert">{error}</div>}
          {s.status !== "verified" && s.status !== "none" && <button className="btn y lg" disabled={busy} onClick={verify}>{t("stepsVerify")}</button>}
        </>
      )}
    </main>
  );
}

export default function StepsPage() {
  return <Shell><Suspense><Steps /></Suspense></Shell>;
}
