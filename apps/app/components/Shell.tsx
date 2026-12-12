"use client";

import { useSession } from "@finscope/app-core";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { useApp } from "../lib/app-context";
import { Busy } from "./Busy";
import { Icon } from "./icons";
import { Logo } from "./Logo";

const NAV = [
  { href: "/campaigns/", key: "campaigns", icon: "bolt" },
  { href: "/leaderboard/", key: "leaderboard", icon: "trophy" },
  { href: "/profile/", key: "profile", icon: "user" },
  { href: "/wallet/", key: "wallet", icon: "wallet" },
  { href: "/account/", key: "settings", icon: "settings" },
] as const;

/** The signed-in frame: side menu on a wide screen, slim rail on a tablet, tab bar on a phone. Sends people who are not signed in (or not through the intro yet) where they belong. */
export function Shell({ children, bare = false }: { children: ReactNode; bare?: boolean }) {
  const { status, profile } = useSession();
  const { t } = useApp();
  const router = useRouter();
  const path = usePathname();

  useEffect(() => {
    if (status === "signedOut") router.replace("/login/");
    else if (status === "signedIn" && profile && !profile.onboarded && !path.startsWith("/welcome") && !path.startsWith("/play")) router.replace("/welcome/");
  }, [status, profile, path, router]);

  if (status !== "signedIn") return <Busy />;
  if (bare) return <>{children}</>;

  const on = (href: string) => path.startsWith(href.slice(0, -1));
  const who = profile?.nickname ?? profile?.name ?? profile?.email ?? "?";
  return (
    <div className="shell">
      <nav className="side" aria-label="Ana gezinme">
        <Link className="brand" href="/campaigns/"><Logo />{t("appName")}</Link>
        {NAV.map((n) => <Link key={n.href} href={n.href} className={`nv ${on(n.href) ? "on" : ""}`}><Icon name={n.icon} />{t(n.key)}</Link>)}
        <div style={{ flex: 1 }} />
        <Link className="row" href="/account/" style={{ padding: "10px 12px", borderTop: "2px solid var(--line)" }}>
          <span className="avatar">{who.slice(0, 1).toUpperCase()}</span>
          <b style={{ fontSize: 14, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{who}</b>
        </Link>
      </nav>
      <nav className="rail" aria-label="Ana gezinme">
        <Link href="/campaigns/" aria-label={t("appName")} style={{ padding: "4px 0 12px" }}><Logo size={32} /></Link>
        {NAV.map((n) => <Link key={n.href} href={n.href} className={`rv ${on(n.href) ? "on" : ""}`}><Icon name={n.icon} />{t(n.key)}</Link>)}
      </nav>
      <div className="shell-main">{children}</div>
      <nav className="tabbar" aria-label="Ana gezinme">
        {NAV.map((n) => <Link key={n.href} href={n.href} className={on(n.href) ? "on" : ""}><Icon name={n.icon} />{t(n.key)}</Link>)}
      </nav>
    </div>
  );
}
