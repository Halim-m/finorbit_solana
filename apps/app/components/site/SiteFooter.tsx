"use client";

import { useSite as useApp } from "@/components/site/site-context";
import { Logo } from "@/components/Logo";
import { APP_HREF } from "@/components/site/site-context";

export function SiteFooter() {
  const { t } = useApp();
  return (
    <footer>
      <div className="wrap">
        <div className="foot-in">
          <div style={{ maxWidth: 300 }}>
            <a className="logo" href="#top">
              <Logo /> Finorbit
            </a>
            <p className="muted" style={{ marginTop: 14, fontSize: 14.5, fontWeight: 600 }}>
              {t("footBlurb")}
            </p>
          </div>
          <div className="foot-links">
            <div className="foot-col">
              <b>{t("footProduct")}</b>
              <a href="#how">{t("navHow")}</a>
              <a href={APP_HREF}>{t("launchApp")}</a>
            </div>
            <div className="foot-col">
              <b>{t("footLegal")}</b>
              <a href="/legal/terms/">{t("footTerms")}</a>
              <a href="/legal/privacy/">{t("footPrivacy")}</a>
              <a href="/legal/rules/">{t("footRules")}</a>
            </div>
          </div>
        </div>
        <div className="foot-bottom">
          <span>© 2026 Finorbit</span>
          <span>{t("footTrust")}</span>
          <a href="https://www.coingecko.com/" target="_blank" rel="noopener noreferrer">{t("footData")}</a>
        </div>
      </div>
    </footer>
  );
}
