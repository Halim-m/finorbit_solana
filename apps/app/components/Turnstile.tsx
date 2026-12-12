"use client";

import { useEffect, useRef } from "react";
import { TURNSTILE_SITE_KEY } from "../lib/config";

declare global {
  interface Window {
    turnstile?: { render(el: HTMLElement, opts: Record<string, unknown>): string; remove(id: string): void };
  }
}

/** Cloudflare Turnstile, loaded only when a site key is configured; without one the page loads no third-party script. */
export function Turnstile({ onToken }: { onToken: (token: string | null) => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!TURNSTILE_SITE_KEY || !box.current) return;
    let widget: string | undefined;
    const mount = () => {
      if (!window.turnstile || !box.current || widget) return;
      widget = window.turnstile.render(box.current, {
        sitekey: TURNSTILE_SITE_KEY,
        callback: (token: string) => onToken(token),
        "expired-callback": () => onToken(null),
        "error-callback": () => onToken(null),
      });
    };
    if (window.turnstile) mount();
    else {
      const s = document.createElement("script");
      s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      s.async = true;
      s.onload = mount;
      document.head.appendChild(s);
    }
    return () => { if (widget && window.turnstile) window.turnstile.remove(widget); };
  }, [onToken]);
  return TURNSTILE_SITE_KEY ? <div ref={box} /> : null;
}
