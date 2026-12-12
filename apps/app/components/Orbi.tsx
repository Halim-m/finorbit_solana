"use client";

import { useEffect, useRef, useState } from "react";

export type Mood = "idle" | "happy" | "excited" | "money" | "sad" | "worried" | "quota" | "scan";
export type Motion = "none" | "bob" | "shake";

const Y = "#f4c63a";
const INK = "#181712";
const WHITE = "#fffdf6";
const BLUE = "#7fb4f5";
const DIM = "#c9aa3d";
const STAR = (d: string, w = 2) => <path d={d} fill={Y} stroke={INK} strokeWidth={w} />;

function Face({ mood, look = [0, 0] }: { mood: Mood; look?: readonly [number, number] }) {
  const [lx, ly] = look;
  const move = (k: number) => ({ transform: `translate(${lx * k}px, ${ly * k}px)`, transition: "transform .14s ease-out" });
  switch (mood) {
    case "happy":
      return (<><circle cx="120" cy="114" r="40" fill={Y} /><circle cx="120" cy="114" r="17" fill={INK} /><circle cx="108" cy="103" r="7" fill={WHITE} /><path d="M92 158 Q120 182 148 158" fill="none" stroke={Y} strokeWidth="9" strokeLinecap="round" /></>);
    case "excited":
      return (<><circle cx="120" cy="112" r="44" fill={Y} /><circle cx="120" cy="112" r="19" fill={INK} /><circle cx="108" cy="100" r="7" fill={WHITE} /><ellipse cx="120" cy="166" rx="11" ry="14" fill={Y} />
        {STAR("M40 60 l4 10 10 4 -10 4 -4 10 -4 -10 -10 -4 10 -4Z")}{STAR("M196 50 l3 7 7 3 -7 3 -3 7 -3 -7 -7 -3 7 -3Z")}
        <path d="M34 118 l-14 -2 M206 118 l14 -2 M60 24 l-6 -12 M180 22 l6 -12" stroke={Y} strokeWidth="5" strokeLinecap="round" /></>);
    case "money":
      return (<><circle cx="120" cy="114" r="43" fill={Y} /><circle cx="120" cy="114" r="34" fill="none" stroke="#b8901f" strokeWidth="3.5" />
        <text x="120" y="130" fontFamily="Space Mono, monospace" fontWeight="700" fontSize="46" textAnchor="middle" fill={INK}>$</text>
        <path d="M92 162 Q120 186 148 162" fill="none" stroke={Y} strokeWidth="9" strokeLinecap="round" />
        {STAR("M40 60 l4 10 10 4 -10 4 -4 10 -4 -10 -10 -4 10 -4Z")}{STAR("M196 50 l3 7 7 3 -7 3 -3 7 -3 -7 -7 -3 7 -3Z")}{STAR("M200 150 l2.5 6 6 2.5 -6 2.5 -2.5 6 -2.5 -6 -6 -2.5 6 -2.5Z")}</>);
    case "sad":
      return (<><circle cx="120" cy="120" r="38" fill={DIM} /><circle cx="120" cy="122" r="16" fill={INK} /><path d="M96 168 Q120 152 144 168" fill="none" stroke={DIM} strokeWidth="8" strokeLinecap="round" /><path d="M168 110 q6 10 0 20 q-6 -10 0 -20Z" fill={BLUE} /></>);
    case "worried":
      return (<><circle cx="120" cy="116" r="40" fill={Y} /><circle cx="126" cy="120" r="17" fill={INK} /><circle cx="116" cy="110" r="6" fill={WHITE} /><path d="M96 166 Q120 152 144 166" fill="none" stroke={Y} strokeWidth="8" strokeLinecap="round" /><path d="M176 96 q6 9 0 18 q-6 -9 0 -18Z" fill={BLUE} stroke={INK} strokeWidth="2" /></>);
    case "quota":
      return (<><circle cx="120" cy="120" r="34" fill={DIM} /><circle cx="120" cy="122" r="14" fill={INK} /><path d="M100 162 Q120 150 140 162" fill="none" stroke={DIM} strokeWidth="7" strokeLinecap="round" /></>);
    case "scan":
      return (<><circle cx="120" cy="116" r="40" fill={Y} /><circle cx="120" cy="116" r="26" fill="none" stroke={INK} strokeWidth="4" opacity="0.5" /><circle cx="120" cy="116" r="15" fill={INK} /><circle cx="110" cy="107" r="6" fill={WHITE} /><path d="M100 160 Q120 172 140 160" fill="none" stroke={Y} strokeWidth="8" strokeLinecap="round" /></>);
    default:
      return (<><circle cx="120" cy="116" r="40" fill={Y} style={move(0.3)} /><g style={move(1)}><circle cx="120" cy="116" r="17" fill={INK} /><circle cx="108" cy="105" r="7" fill={WHITE} /></g><path d="M96 160 Q120 178 144 160" fill="none" stroke={Y} strokeWidth="8" strokeLinecap="round" /></>);
  }
}

/** How far (viewBox units) the pupil may travel from the centre of the eye. */
const REACH = 14;

/** The caret of a focused text field, in viewport coordinates (an email field has no selectionStart: the end then). */
function caretPoint(el: HTMLInputElement): [number, number] {
  const r = el.getBoundingClientRect();
  const cs = getComputedStyle(el);
  const before = el.value.slice(0, el.selectionStart ?? el.value.length);
  const ctx = document.createElement("canvas").getContext("2d");
  let w = 0;
  if (ctx) {
    ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    w = ctx.measureText(before).width + (parseFloat(cs.letterSpacing) || 0) * before.length;
  }
  const x = r.left + (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.borderLeftWidth) || 0) + w - el.scrollLeft;
  return [Math.min(x, r.right), r.top + r.height / 2];
}

/** The pupil offset that makes the eye at `box` look at `point`. */
function lookAt(box: DOMRect, size: number, point: [number, number]): [number, number] {
  const ex = box.left + (size * 120) / 240, ey = box.top + (size * 116) / 240;
  const dx = point[0] - ex, dy = point[1] - ey;
  const d = Math.hypot(dx, dy);
  if (d < 1) return [0, 0];
  const k = (REACH * Math.min(1, d / 180)) / d;
  return [dx * k, dy * k];
}

/** Follows the pointer, and while a text field is focused the caret, so Orbi watches what is typed. */
function useWatch(on: boolean, size: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [look, setLook] = useState<readonly [number, number]>([0, 0]);
  useEffect(() => {
    if (!on) return;
    let frame = 0;
    let target: [number, number] | null = null;
    let pointer: [number, number] | null = null;
    const aim = (p: [number, number] | null) => {
      target = p;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const box = ref.current?.getBoundingClientRect();
        setLook(box && target ? lookAt(box, size, target) : [0, 0]);
      });
    };
    const field = () => {
      const el = document.activeElement;
      return el instanceof HTMLInputElement && /^(email|text|search|tel|url|password|)$/.test(el.type) ? el : null;
    };
    const onPointer = (e: PointerEvent) => { pointer = [e.clientX, e.clientY]; if (!field()) aim(pointer); };
    const onType = () => { const el = field(); if (el) aim(caretPoint(el)); };
    const onOut = () => setTimeout(() => { if (!field()) aim(pointer); });
    window.addEventListener("pointermove", onPointer, { passive: true });
    document.addEventListener("focusin", onType);
    document.addEventListener("input", onType);
    document.addEventListener("keyup", onType);
    document.addEventListener("selectionchange", onType);
    document.addEventListener("focusout", onOut);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", onPointer);
      document.removeEventListener("focusin", onType);
      document.removeEventListener("input", onType);
      document.removeEventListener("keyup", onType);
      document.removeEventListener("selectionchange", onType);
      document.removeEventListener("focusout", onOut);
    };
  }, [on, size]);
  return { ref, look };
}

/**
 * Orbi's moon: a small yellow moon on a tilted ring round its waist. The ring and the moon are drawn twice, the far
 * half behind the body and the near half in front, so the moon really goes round (each copy shows for its half).
 */
const RING = { cx: 120, cy: 178, rx: 110, ry: 22, tilt: -8 };
const ARC = (sweep: 0 | 1, from: number) => {
  const { cx, cy, rx, ry } = RING;
  return `M${cx + from * rx} ${cy} A${rx} ${ry} 0 0 ${sweep} ${cx - from * rx} ${cy}`;
};
// starts at the right and goes clockwise on screen: first the near (lower) half, then the far one
const LOOP = `M${RING.cx + RING.rx} ${RING.cy} A${RING.rx} ${RING.ry} 0 1 1 ${RING.cx - RING.rx} ${RING.cy} A${RING.rx} ${RING.ry} 0 1 1 ${RING.cx + RING.rx} ${RING.cy}`;

function Moon({ near, period, still, ring }: { near: boolean; period: number; still: boolean; ring: number }) {
  const r = near ? 9 : 7.5;
  return (
    <g transform={`rotate(${RING.tilt} ${RING.cx} ${RING.cy})`}>
      {ring > 0 && <path d={near ? ARC(0, -1) : ARC(0, 1)} fill="none" stroke={Y} strokeWidth="2.5" strokeDasharray="2 7" strokeLinecap="round" opacity={ring} />}
      {still ? (near && <circle cx={RING.cx + RING.rx * 0.72} cy={RING.cy + RING.ry * 0.69} r={r} fill={Y} stroke={INK} strokeWidth="2.5" />) : (
        <circle r={r} fill={Y} stroke={INK} strokeWidth="2.5" opacity={near ? 1 : 0}>
          <animateMotion dur={`${period}s`} repeatCount="indefinite" path={LOOP} />
          <animate attributeName="opacity" dur={`${period}s`} repeatCount="indefinite" calcMode="discrete" keyTimes="0;0.5" values={near ? "1;0" : "0;1"} />
        </circle>
      )}
    </g>
  );
}

export function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const m = window.matchMedia("(prefers-reduced-motion: reduce)");
    const on = () => setReduced(m.matches);
    on();
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return reduced;
}

/**
 * The mascot. Black body on every theme (a soft light shadow lifts it off the dark one).
 * moon: a little moon circling on a dotted ring, "fast" while something is in progress, "slow" as a calm accent
 * (kept for a couple of places on purpose, not every mascot).
 * watch: the eye follows the pointer and, while typing, the caret (the idle face only). */
export function Orbi({ mood = "idle", size = 120, motion = "none", label, watch = false, moon: orbit }: { mood?: Mood; size?: number; motion?: Motion; label?: string; watch?: boolean; moon?: "slow" | "fast" }) {
  const { ref, look } = useWatch(watch, size);
  const reduced = useReducedMotion();
  const moon = !!orbit;
  const period = orbit === "fast" ? 1.5 : 9;
  const ring = orbit === "fast" ? 0.85 : 0.35;
  const cls = motion === "bob" ? "sk-bob" : motion === "shake" ? "sk-shake" : undefined;
  return (
    <div ref={ref} className={cls} style={{ width: size, height: Math.round((size * 250) / 240), flex: "none" }}>
      <svg viewBox="0 0 240 250" width={size} height={Math.round((size * 250) / 240)} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true} style={{ overflow: "visible", display: "block", filter: size < 70 ? "var(--orbi-fx-sm)" : "var(--orbi-fx)" }}>
        <ellipse cx="120" cy="234" rx="50" ry="8" fill={INK} opacity="0.14" />
        {moon && <Moon near={false} period={period} still={reduced} ring={ring} />}
        <g transform="rotate(103.342 158.34451 55.817)"><path d="m181.97678,26.37875l-47.26546,-4.3886l15.79196,67.65412l31.4735,-63.26552z" fill={INK} /></g>
        <g transform="rotate(13.7684 51.89251 91.301)"><path d="m75.52517,61.86262l-47.26546,-4.3886l15.79196,67.65412l31.4735,-63.26552z" fill={INK} /></g>
        <ellipse cx="104" cy="214" rx="15" ry="8" fill={INK} /><ellipse cx="138" cy="214" rx="15" ry="8" fill={INK} />
        <circle cx="120" cy="124" r="84" fill={INK} />
        <Face mood={mood} look={look} />
        {moon && <Moon near period={period} still={reduced} ring={ring} />}
      </svg>
    </div>
  );
}
