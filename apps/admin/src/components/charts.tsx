import { useEffect, useRef, useState, type ReactNode } from 'react';
import { num } from '../lib/format';

// Plain SVG charts (no chart library): an area over time, a donut and horizontal bars. Every mark has a hover read-out
// and every chart a legend or labels in text, so nothing depends on colour alone.

/** Categorical slots in a fixed order (validated for colour-vision deficiency); a ninth series folds into "Other". */
const SLOTS = 7;
export const seriesColor = (i: number) => `var(--s${(i % 8) + 1})`;

export function ChartCard({ title, hint, children, actions }: { title: string; hint?: ReactNode; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="card chart-card">
      <div className="chart-head">
        <h2>{title}{hint && <small>{hint}</small>}</h2>
        {actions}
      </div>
      {children}
    </section>
  );
}

/** Round axis ticks: 0, 250, 500, 750 … covering `max`. */
export function niceTicks(max: number, count = 4): number[] {
  if (!(max > 0)) return [0, 1];
  const raw = max / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag;
  const ticks: number[] = [];
  for (let t = 0; t <= max + step * 0.999; t += step) ticks.push(Number(t.toPrecision(12)));
  return ticks;
}

const compact = (v: number) => {
  const a = Math.abs(v);
  if (a >= 1e9) return `${+(v / 1e9).toFixed(1)}B`;
  if (a >= 1e6) return `${+(v / 1e6).toFixed(1)}M`;
  if (a >= 1e3) return `${+(v / 1e3).toFixed(1)}K`;
  return `${+v.toFixed(2)}`;
};

export interface Point { x: number; y: number; label: string }

/** The element's width in CSS pixels, so an SVG draws at 1:1 and its text keeps its size (640 until measured). */
function useWidth<T extends Element>(fallback = 640) {
  // a callback ref: the element may appear after the first render (an empty chart becomes a chart)
  const [el, setEl] = useState<T | null>(null);
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    if (!el) return;
    const w = Math.round(el.getBoundingClientRect().width);
    if (w > 0) setWidth(w);
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => { if (e && e.contentRect.width > 0) setWidth(Math.round(e.contentRect.width)); });
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return [setEl, width] as const;
}

/** A filled line with a crosshair read-out. `x` is any increasing number (a day's time, a minute); `label` names it. */
export function AreaChart({ data, height = 200, format = num, empty = 'Not enough data yet for a chart.', prefix = '' }: {
  data: Point[]; height?: number; format?: (v: number) => string; empty?: string; prefix?: string;
}) {
  const ref = useRef<SVGSVGElement>(null);
  const [wrap, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  if (data.length < 2) return <div className="empty">{empty}</div>;
  const m = { top: 12, right: 14, bottom: 24, left: 48 };
  const x0 = data[0]!.x;
  const x1 = data[data.length - 1]!.x;
  const ticks = niceTicks(Math.max(...data.map((d) => d.y)));
  const yMax = ticks[ticks.length - 1] || 1;
  const sx = (x: number) => m.left + ((x - x0) / (x1 - x0 || 1)) * (width - m.left - m.right);
  const sy = (y: number) => height - m.bottom - (y / yMax) * (height - m.top - m.bottom);
  const line = data.map((d, i) => `${i ? 'L' : 'M'}${sx(d.x).toFixed(1)},${sy(d.y).toFixed(1)}`).join('');
  const area = `${line}L${sx(x1).toFixed(1)},${sy(0)}L${sx(x0).toFixed(1)},${sy(0)}Z`;
  const tickCount = width < 420 ? 3 : 5;
  const xTicks = [...new Set(Array.from({ length: tickCount }, (_, i) => Math.round((i / (tickCount - 1)) * (data.length - 1))))].map((i) => data[i]!);
  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const box = ref.current!.getBoundingClientRect();
    const px = ((e.clientX - box.left) / box.width) * width;
    let best = 0;
    data.forEach((d, i) => { if (Math.abs(sx(d.x) - px) < Math.abs(sx(data[best]!.x) - px)) best = i; });
    setHover(best);
  };
  const h = hover === null ? null : data[hover]!;
  return (
    <div className="chart-wrap" ref={wrap}>
      <svg ref={ref} className="chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${data.length} points from ${data[0]!.label} to ${data[data.length - 1]!.label}`}
        onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
        <g className="grid">{ticks.map((t) => <line key={t} x1={m.left} x2={width - m.right} y1={sy(t)} y2={sy(t)} />)}</g>
        <path className="area-fill" d={area} />
        <path className="area-line" d={line} />
        <g className="axis">
          {ticks.map((t) => <text key={t} x={m.left - 6} y={sy(t) + 4} textAnchor="end">{prefix}{compact(t)}</text>)}
          {xTicks.map((t, i) => <text key={i} x={sx(t.x)} y={height - 6} textAnchor={i === 0 ? 'start' : i === xTicks.length - 1 ? 'end' : 'middle'}>{t.label}</text>)}
        </g>
        {h && (
          <g className="cross">
            <line x1={sx(h.x)} x2={sx(h.x)} y1={m.top} y2={height - m.bottom} />
            <circle cx={sx(h.x)} cy={sy(h.y)} r={5} />
          </g>
        )}
      </svg>
      {h && (
        <div className="tip" style={{ left: `${(sx(h.x) / width) * 100}%` }}>
          <b>{format(h.y)}</b> <span>{h.label}</span>
        </div>
      )}
    </div>
  );
}

export interface Slice { label: string; value: number }

/** Biggest first; past seven slices the rest fold into "Other" (a colour per slot, never reused). */
export function foldSlices(slices: Slice[], slots = SLOTS): Slice[] {
  const sorted = slices.filter((s) => s.value > 0).sort((a, b) => b.value - a.value);
  if (sorted.length <= slots + 1) return sorted;
  const rest = sorted.slice(slots).reduce((s, x) => s + x.value, 0);
  return [...sorted.slice(0, slots), { label: 'Other', value: rest }];
}

const share = (v: number, total: number) => {
  const p = (v / total) * 100;
  return p > 0 && p < 1 ? '<1%' : `${Math.round(p)}%`;
};

/** A donut with the total in the middle and a legend with values. */
export function Donut({ slices, format = num, sub, empty = 'No data yet.' }: { slices: Slice[]; format?: (v: number) => string; sub?: string; empty?: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const parts = foldSlices(slices);
  const total = parts.reduce((s, x) => s + x.value, 0);
  if (!(total > 0)) return <div className="empty">{empty}</div>;
  const R = 80;
  const r = 52;
  let angle = -Math.PI / 2;
  const gap = parts.length > 1 ? 0.025 : 0;
  const paths = parts.map((p) => {
    const sweep = (p.value / total) * Math.PI * 2;
    const a0 = angle + gap / 2;
    const a1 = angle + Math.max(sweep - gap / 2, gap / 2 + 0.0001);
    angle += sweep;
    if (parts.length === 1) return `M0,${-R}A${R},${R} 0 1 1 -0.01,${-R}ZM0,${-r}A${r},${r} 0 1 0 0.01,${-r}Z`;
    const large = a1 - a0 > Math.PI ? 1 : 0;
    const pt = (rad: number, a: number) => `${(rad * Math.cos(a)).toFixed(2)},${(rad * Math.sin(a)).toFixed(2)}`;
    return `M${pt(R, a0)}A${R},${R} 0 ${large} 1 ${pt(R, a1)}L${pt(r, a1)}A${r},${r} 0 ${large} 0 ${pt(r, a0)}Z`;
  });
  const h = hover === null ? null : parts[hover]!;
  return (
    <div className="donut-wrap">
      <svg className="chart donut" viewBox="-90 -90 180 180" width={170} height={170} role="img" aria-label={`${parts.length} parts, total ${format(total)}`}>
        {paths.map((d, i) => (
          <path key={parts[i]!.label} d={d} fill={seriesColor(i)} fillRule="evenodd" className={hover === null || hover === i ? 'slice' : 'slice dim'}
            onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)} />
        ))}
        <text className="donut-center" y={h ? 2 : 4}>{h ? share(h.value, total) : format(total)}</text>
        <text className="donut-sub" y={20}>{h ? h.label.slice(0, 14) : sub}</text>
      </svg>
      <ul className="legend">
        {parts.map((s, i) => (
          <li key={s.label} className={hover === i ? 'on' : ''} onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)}>
            <i style={{ background: seriesColor(i) }} />{s.label} <b>{format(s.value)}</b> <span className="muted">{share(s.value, total)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Horizontal bars, biggest first as given; `sub` is a second number shown after the value. */
export function HBars({ rows, format = num, empty = 'No data yet.' }: { rows: { name: string; value: number; sub?: string }[]; format?: (v: number) => string; empty?: string }) {
  const top = Math.max(0, ...rows.map((r) => r.value));
  if (!rows.length || !(top > 0)) return <div className="empty">{empty}</div>;
  return (
    <div className="hbars">
      {rows.map((r) => (
        <div className="hbar" key={r.name} title={`${r.name}: ${format(r.value)}${r.sub ? ` · ${r.sub}` : ''}`}>
          <span className="name">{r.name}</span>
          <span className="track"><span className="fill" style={{ width: `${Math.max(1, (r.value / top) * 100)}%` }} /></span>
          <b>{format(r.value)}</b>
          {r.sub !== undefined && <span className="muted small sub">{r.sub}</span>}
        </div>
      ))}
    </div>
  );
}

/** A day "2026-12-01" as an x value and a short label. */
export const dayPoint = (day: string, y: number): Point => {
  const t = new Date(`${day.slice(0, 10)}T00:00:00Z`).getTime();
  return { x: t, y, label: new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }) };
};
