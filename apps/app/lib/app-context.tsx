"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { tr, type Key, type Lang } from "./t";

export type ThemeMode = "system" | "light" | "dark";

interface AppValue {
  lang: Lang;
  setLang(l: Lang): void;
  themeMode: ThemeMode;
  setThemeMode(m: ThemeMode): void;
  dark: boolean;
  t(key: Key): string;
}

const Ctx = createContext<AppValue | null>(null);
const read = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const write = (k: string, v: string) => {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* private mode */
  }
};

export function AppProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>("tr");
  const [themeMode, setThemeState] = useState<ThemeMode>("system");
  const [systemDark, setSystemDark] = useState(false);

  useEffect(() => {
    const l = read("fs-lang");
    if (l === "tr" || l === "en") setLangState(l);
    else if (navigator.language.toLowerCase().startsWith("en")) setLangState("en");
    const m = read("fs-theme");
    if (m === "light" || m === "dark" || m === "system") setThemeState(m);
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    setSystemDark(mq.matches);
    const on = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);

  const dark = themeMode === "system" ? systemDark : themeMode === "dark";
  useEffect(() => {
    document.body.classList.toggle("dark", dark);
    // the pre-paint attribute follows the choice too, or switching dark -> light would not take until a reload
    document.documentElement.toggleAttribute("data-dark", dark);
    document.documentElement.lang = lang;
  }, [dark, lang]);

  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    write("fs-lang", l);
  }, []);
  const setThemeMode = useCallback((m: ThemeMode) => {
    setThemeState(m);
    write("fs-theme", m);
  }, []);

  const value = useMemo<AppValue>(
    () => ({ lang, setLang, themeMode, setThemeMode, dark, t: (key) => tr(lang, key) }),
    [lang, setLang, themeMode, setThemeMode, dark],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp(): AppValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("useApp outside AppProvider");
  return v;
}
