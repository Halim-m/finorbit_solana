"use client";

import { useState } from "react";

export interface TimelineMonth {
  month: string;
  activity: string | null;
  categories: { key: string; share: number }[];
}

const MONTHS: Record<"tr" | "en", string[]> = {
  tr: ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"],
  en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
};
/** the four accents of the palette, then the muted line for whatever is left */
const COLORS = ["var(--yellow)", "var(--blue)", "var(--green)", "var(--red)"];

/** Twelve months of what a person traded, as stacked shares per month. Shares only: the product never shows amounts. */
export function Timeline({ months, label, lang }: { months: TimelineMonth[]; label: (key: string) => string; lang: "tr" | "en" }) {
  const [picked, setPicked] = useState<number | null>(null);
  // one color per category across the whole chart, the busiest first
  const weight = new Map<string, number>();
  for (const m of months) for (const c of m.categories) weight.set(c.key, (weight.get(c.key) ?? 0) + c.share);
  const keys = [...weight].sort((a, b) => b[1] - a[1]).map(([k]) => k);
  const color = (key: string) => COLORS[keys.indexOf(key)] ?? "var(--muted)";
  const shown = picked === null ? null : months[picked];
  const name = (month: string) => `${MONTHS[lang][Number(month.slice(5, 7)) - 1]} ${month.slice(2, 4)}`;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div role="list" style={{ display: "grid", gridTemplateColumns: `repeat(${months.length}, minmax(0, 1fr))`, gap: 6, alignItems: "end", height: 140 }}>
        {months.map((m, i) => {
          const total = m.categories.reduce((s, c) => s + c.share, 0);
          return (
            <button
              key={m.month}
              role="listitem"
              type="button"
              onClick={() => setPicked(picked === i ? null : i)}
              aria-label={`${name(m.month)}: ${m.categories.map((c) => `${label(c.key)} %${Math.round(c.share * 100)}`).join(", ") || "—"}`}
              aria-pressed={picked === i}
              style={{
                height: "100%",
                display: "flex",
                flexDirection: "column-reverse",
                border: "2px solid var(--bd)",
                borderRadius: 8,
                overflow: "hidden",
                padding: 0,
                background: total ? "var(--card)" : "var(--paper)",
                cursor: "pointer",
                outline: picked === i ? "3px solid var(--yellow)" : undefined,
              }}
            >
              {m.categories.map((c) => (
                <span key={c.key} style={{ height: `${c.share * 100}%`, background: color(c.key), borderTop: "1px solid var(--bd)" }} />
              ))}
            </button>
          );
        })}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: `repeat(${months.length}, minmax(0, 1fr))`, gap: 6 }}>
        {months.map((m) => (
          <span key={m.month} className="mono muted" style={{ fontSize: 10, textAlign: "center" }}>{name(m.month)}</span>
        ))}
      </div>
      <div className="row" style={{ gap: 12, flexWrap: "wrap" }}>
        {keys.slice(0, COLORS.length).map((k) => (
          <span key={k} className="row" style={{ gap: 6, fontSize: 12 }}>
            <span style={{ width: 12, height: 12, borderRadius: 3, border: "2px solid var(--bd)", background: color(k) }} />
            {label(k)}
          </span>
        ))}
      </div>
      {shown && (
        <div className="card flat" style={{ padding: "10px 14px", display: "flex", flexDirection: "column", gap: 6 }}>
          <b>{name(shown.month)}</b>
          {shown.categories.map((c) => (
            <div key={c.key} className="kv"><span className="muted">{label(c.key)}</span><b className="mono">%{Math.round(c.share * 100)}</b></div>
          ))}
          {shown.activity && <div className="kv"><span className="muted">{lang === "tr" ? "İşlem" : "Transactions"}</span><b className="mono">{shown.activity}</b></div>}
        </div>
      )}
    </div>
  );
}
