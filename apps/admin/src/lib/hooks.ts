import type { CampaignInput, RuleGroup } from '@finscope/contracts';
import { useQuery } from '@tanstack/react-query';
import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { getCatalog } from '../api';
import { bandLabel, FAMILY_LABEL, sourceLabel } from './format';
import type { Metric } from './rule';

/** Every screen of the console. Objects (a rule, a draft) travel in memory; the rest is also in the URL hash. */
export type View =
  | { kind: 'overview' }
  | { kind: 'people'; rule?: RuleGroup }
  | { kind: 'person'; id: number; rule?: RuleGroup }
  | { kind: 'segments' }
  | { kind: 'list' }
  | { kind: 'edit'; id: number; draft?: CampaignInput }
  | { kind: 'preview'; draft: CampaignInput; note?: string }
  | { kind: 'payout'; id: number; title: string }
  | { kind: 'analysis' }
  | { kind: 'wallets' }
  | { kind: 'tracking'; id?: number }
  | { kind: 'boards' }
  | { kind: 'tasks' }
  | { kind: 'users' }
  | { kind: 'support' }
  | { kind: 'data'; tab?: string }
  | { kind: 'system' };

export interface Nav {
  go: (view: View) => void;
  /** a full admin; false for the jury's read-only account (and until the role is known) */
  admin: boolean;
  jury: boolean;
}
export const NavContext = createContext<Nav>({ go: () => undefined, admin: false, jury: false });
export const useNav = () => useContext(NavContext);

/** The catalog of metrics, cached: it changes only when the API is deployed or new DEXes show up. */
export function useCatalog() {
  const query = useQuery({ queryKey: ['catalog'], queryFn: getCatalog, staleTime: 300_000 });
  const catalog = query.data;
  const derived = useMemo(() => {
    const byKey: Record<string, Metric> = {};
    for (const m of catalog?.metrics ?? []) byKey[m.key] = m;
    const categoryLabel = (k: string) => catalog?.categories.find((c) => c.key === k)?.label ?? k;
    /** an enum value in words: a category key, a size band, a source */
    const valueLabel = (v: string) => catalog?.categories.find((c) => c.key === v)?.label ?? sourceLabel(bandLabel(v));
    /** "Category · Bought ($) · Meme" for a metric and its param */
    const metricLabel = (key: string, param?: string | null) => {
      const m = byKey[key];
      const base = m ? m.label : key;
      if (!param) return base;
      const p = m?.family === 'category' ? categoryLabel(param) : m?.family === 'token' && param.length > 12 ? `${param.slice(0, 4)}…${param.slice(-4)}` : param;
      return `${base} · ${p}`;
    };
    const grouped: [string, Metric[]][] = [];
    for (const m of catalog?.metrics ?? []) {
      const g = grouped.find(([name]) => name === m.group);
      if (g) g[1].push(m);
      else grouped.push([m.group, [m]]);
    }
    return { catalog, byKey, grouped, categoryLabel, valueLabel, metricLabel, familyLabel: (f: string) => FAMILY_LABEL[f] ?? f };
  }, [catalog]);
  return { ...derived, query };
}

/** `value` once it has stopped changing for `ms`. Compared by content: a freshly built object with the same content is no change. */
export function useDebounced<T>(value: T, ms = 350): T {
  const key = JSON.stringify(value);
  const [v, setV] = useState(value);
  const latest = useRef(value);
  latest.current = value;
  useEffect(() => {
    const t = setTimeout(() => setV(latest.current), ms);
    return () => clearTimeout(t);
  }, [key, ms]);
  return v;
}

/** State that survives a reload of the tab (sessionStorage), for the People screen's rule and columns. */
export function useSessionState<T>(key: string, initial: () => T): [T, (v: T | ((p: T) => T)) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = sessionStorage.getItem(key);
      return raw ? (JSON.parse(raw) as T) : initial();
    } catch {
      return initial();
    }
  });
  useEffect(() => {
    try {
      sessionStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* private mode */
    }
  }, [key, value]);
  return [value, setValue];
}
