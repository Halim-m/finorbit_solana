import type { Metadata, Viewport } from "next";
import { Nunito, Space_Mono } from "next/font/google";
import type { ReactNode } from "react";
import { Providers } from "../components/Providers";
import "./globals.css";
import "./site.css";

const nunito = Nunito({ subsets: ["latin", "latin-ext"], weight: ["600", "700", "800", "900"], variable: "--font-nunito", display: "swap" });
const spaceMono = Space_Mono({ subsets: ["latin", "latin-ext"], weight: ["400", "700"], variable: "--font-space-mono", display: "swap" });

export const metadata: Metadata = {
  title: "Finorbit",
  description: "Projelerin yörüngesine gir. Doğru bil, kripto kazan.",
  robots: { index: false }, // the app itself needs no search listing; the landing site is the front door
};
export const viewport: Viewport = { width: "device-width", initialScale: 1 };

// the persisted theme before first paint, so a dark user never sees a light flash; and, before any module loads,
// zod told not to probe eval (the CSP forbids it, so the probe would only produce a violation report)
const themeScript = `globalThis.__zod_globalConfig=Object.assign(globalThis.__zod_globalConfig||{},{jitless:true});(function(){try{var m=localStorage.getItem('fs-theme');var d=m==='dark'||((!m||m==='system')&&matchMedia('(prefers-color-scheme: dark)').matches);if(d)document.documentElement.setAttribute('data-dark','1')}catch(e){}})();`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="tr" className={`${nunito.variable} ${spaceMono.variable}`} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: themeScript }} /></head>
      <body><Providers>{children}</Providers></body>
    </html>
  );
}
