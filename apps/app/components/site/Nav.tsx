"use client";

import { useSite as useApp } from "@/components/site/site-context";
import { Logo } from "@/components/Logo";
import { APP_HREF } from "@/components/site/site-context";

const sunIc = (
  <>
    <circle cx="12" cy="12" r="4.2" />
    <path d="M12 2.5v2.2M12 19.3v2.2M4.6 4.6l1.6 1.6M17.8 17.8l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.6 19.4l1.6-1.6M17.8 6.2l1.6-1.6" />
  </>
);
const moonIc = <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z" />;

export function Nav() {
  const { t, lang, toggleLang, theme, toggleTheme } = useApp();

  return (
    <header className="nav">
      <div className="wrap nav-in">
        <a className="logo" href="#top">
          <Logo /> Finorbit
        </a>
        <nav className="nav-links">
          <a href="#how">{t("navHow")}</a>
          <a href="#mechanic">{t("navRewards")}</a>
        </nav>
        <div className="nav-right">
          <button className="icon-btn" id="lang" aria-label="Dil değiştir" onClick={toggleLang}>
            {lang === "tr" ? "EN" : "TR"}
          </button>
          <button className="icon-btn" id="theme" aria-label="Tema değiştir" onClick={toggleTheme}>
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              {theme === "dark" ? sunIc : moonIc}
            </svg>
          </button>
          <a className="btn" href={APP_HREF}>
            {t("launchApp")}
          </a>
        </div>
      </div>
    </header>
  );
}
