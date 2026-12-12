"use client";

import { useApp } from "../../lib/app-context";
import { DICT, type Lang } from "../../lib/site-i18n";

/** Where the site's "open the app" buttons go: the app's own front room (signed-out people land on sign-in). */
export const APP_HREF = "/campaigns/";

/** The landing page's view of the app's language and theme (one choice for the whole site), plus its own copy. */
export function useSite(): { lang: Lang; toggleLang(): void; t(key: string): string; theme: "light" | "dark"; toggleTheme(): void } {
  const app = useApp();
  return {
    lang: app.lang,
    toggleLang: () => app.setLang(app.lang === "tr" ? "en" : "tr"),
    t: (key) => DICT[key]?.[app.lang] ?? "",
    theme: app.dark ? "dark" : "light",
    toggleTheme: () => app.setThemeMode(app.dark ? "light" : "dark"),
  };
}
