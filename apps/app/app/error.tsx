"use client";

import Link from "next/link";
import { useApp } from "../lib/app-context";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  const { t } = useApp();
  return (
    <div className="fs">
    <main className="center">
      <div className="empty" style={{ maxWidth: 380 }}>
        <h1 style={{ fontSize: 28 }}>{t("errorTitle")}</h1>
        <p className="muted">{t("errorBody")}</p>
        <button className="btn y lg" onClick={reset}>{t("tryAgain")}</button>
        <Link className="btn" href="/campaigns/">{t("goHome")}</Link>
      </div>
    </main>
    </div>
  );
}
