"use client";

import { useNotifications, useSession } from "@finscope/app-core";
import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect } from "react";
import { Shell } from "@/components/Shell";
import { Icon } from "@/components/icons";
import { useApp } from "@/lib/app-context";

export default function NotificationsPage() {
  const { t, lang } = useApp();
  const { client } = useSession();
  const qc = useQueryClient();
  const q = useNotifications();
  const unread = q.data?.unread ?? 0;
  const markRead = async () => { await client.request("POST", "/notifications/read"); await qc.invalidateQueries({ queryKey: ["notifications"] }); };
  // opening the list is what reads it; the dots stay on this visit so you can see what was new
  useEffect(() => { if (unread > 0) { const id = setTimeout(() => void markRead(), 2500); return () => clearTimeout(id); } }, [unread]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Shell>
      <main className="wrap" style={{ maxWidth: 720, display: "flex", flexDirection: "column", gap: 16 }}>
        <div className="row between"><Link className="row" href="/campaigns/" style={{ fontWeight: 900 }}><Icon name="back" />{t("campaigns")}</Link>{unread > 0 && <button className="btn sm" onClick={markRead}>{t("markRead")}</button>}</div>
        <h1>{t("notifications")}</h1>
        {q.data && q.data.notifications.length === 0 && <div className="empty"><h3>{t("noNotifications")}</h3><p className="muted">{t("noNotificationsBody")}</p></div>}
        {q.data?.notifications.map((n) => {
          const inner = (
            <div className="row" style={{ alignItems: "flex-start" }}>
              <span style={{ width: 10, height: 10, borderRadius: "50%", background: n.read ? "transparent" : "var(--red)", marginTop: 7, flex: "none" }} />
              <div style={{ flex: 1, minWidth: 0 }}><b>{n.title[lang]}</b><div className="muted" style={{ fontSize: 14, overflowWrap: "anywhere" }}>{n.body[lang]}</div></div>
              <span className="lbl">{new Date(n.createdAt).toLocaleDateString(lang === "tr" ? "tr-TR" : "en-US")}</span>
            </div>
          );
          return n.link
            ? <Link key={n.id} href={n.link} className={`card ${n.read ? "flat" : ""}`} style={{ padding: "12px 16px", background: n.read ? undefined : "var(--yellow-soft)" }}>{inner}</Link>
            : <div key={n.id} className={`card ${n.read ? "flat" : ""}`} style={{ padding: "12px 16px", background: n.read ? undefined : "var(--yellow-soft)" }}>{inner}</div>;
        })}
      </main>
    </Shell>
  );
}
