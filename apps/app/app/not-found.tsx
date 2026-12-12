"use client";

import Link from "next/link";
import { Orbi } from "../components/Orbi";
import { useApp } from "../lib/app-context";

export default function NotFound() {
  const { t } = useApp();
  return (
    <div className="fs">
    <main className="center">
      <div className="empty" style={{ maxWidth: 380 }}>
        <Orbi mood="scan" motion="bob" size={120} />
        <span className="lbl">404</span>
        <h1 style={{ fontSize: 28 }}>{t("notFoundTitle")}</h1>
        <p className="muted">{t("notFoundBody")}</p>
        <Link className="btn y lg" href="/campaigns/">{t("goHome")}</Link>
      </div>
    </main>
    </div>
  );
}
