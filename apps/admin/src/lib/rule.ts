import type { AnalyticsCatalog, RuleCondition, RuleGroup, RuleWindow } from '@finscope/contracts';

// The segment rule tree the visual builder edits (packages/contracts/src/analytics.ts). Pure helpers, no React.

export type Metric = AnalyticsCatalog['metrics'][number];
export type RuleNode = RuleGroup | RuleCondition;

export const emptyRule = (): RuleGroup => ({ op: 'and', rules: [] });
export const isGroup = (n: RuleNode): n is RuleGroup => 'rules' in n;

/** Multi-value operators: the value is a list. */
export const MULTI = new Set(['in', 'not_in', 'has_any', 'has_all']);

/** The rule language's operators per metric type (the API's catalog sends its own; these are the fallback). */
const DEFAULT_OPS: Record<string, string[]> = {
  usd: ['>=', '>', '<=', '<', '=', '!='],
  count: ['>=', '>', '<=', '<', '=', '!='],
  days: ['>=', '>', '<=', '<', '=', '!='],
  pct: ['>=', '>', '<=', '<'],
  score: ['>=', '>', '<=', '<'],
  date: ['after', 'before'],
  enum: ['=', '!=', 'in', 'not_in'],
  list: ['has', 'not_has', 'has_any', 'has_all'],
  text: ['=', '!=', 'contains', 'not_contains'],
};

export const OP_LABEL: Record<string, string> = {
  '=': '=', '!=': '≠', '>': '>', '>=': '≥', '<': '<', '<=': '≤',
  in: 'is one of', not_in: 'is none of', has: 'has', not_has: 'does not have', has_any: 'has any of', has_all: 'has all of',
  contains: 'contains', not_contains: 'does not contain', before: 'before', after: 'after',
};

/** The catalog's operators are keyed by metric type (or, if the API chose so, by metric key). */
export function opsFor(m: Metric, catalog: Pick<AnalyticsCatalog, 'ops'>): string[] {
  const ops = catalog.ops[m.key] ?? catalog.ops[m.type] ?? DEFAULT_OPS[m.type] ?? ['='];
  return ops.length ? ops : ['='];
}

export interface Option { value: string; label: string }

/** The values an enum (or list) metric can take, with their labels. */
export function enumOptions(m: Metric, catalog: AnalyticsCatalog): Option[] {
  const cat = (k: string) => catalog.categories.find((c) => c.key === k)?.label ?? k;
  if (m.values?.length) return m.values.map((v) => ({ value: v, label: m.key.includes('category') ? cat(v) : v }));
  if (m.key === 'size_band') return catalog.sizeBands.map((v) => ({ value: v, label: v }));
  if (m.key === 'top_category') return catalog.categories.map((c) => ({ value: c.key, label: c.label }));
  if (m.key === 'top_protocol') return catalog.protocols.map((v) => ({ value: v, label: v }));
  if (m.key === 'kind') return [{ value: 'app', label: 'App account' }, { value: 'tracked', label: 'Tracked wallet' }];
  return [];
}

/** A family's params: category keys, tx types, DEXes; null for `token`, whose param is any mint (typed in). */
export function paramOptions(family: Metric['family'], catalog: AnalyticsCatalog): Option[] | null {
  if (family === 'category') return catalog.categories.map((c) => ({ value: c.key, label: c.label }));
  if (family === 'txtype') return catalog.txTypes.map((v) => ({ value: v, label: v }));
  if (family === 'protocol') return catalog.protocols.map((v) => ({ value: v, label: v }));
  return null;
}

export const isoDay = (daysBack: number, now = Date.now()) => new Date(now - daysBack * 864e5).toISOString().slice(0, 10);

/** A new condition on a metric: its first sensible operator and an empty (or first) value. */
export function defaultCondition(m: Metric, catalog: AnalyticsCatalog): RuleCondition {
  const ops = opsFor(m, catalog);
  const cmp = ops.includes('>=') ? '>=' : ops[0]!;
  const c: RuleCondition = { metric: m.key, cmp, value: '' };
  if (m.family) c.param = paramOptions(m.family, catalog)?.[0]?.value ?? '';
  if (m.type === 'enum' || m.type === 'list') {
    const first = enumOptions(m, catalog)[0]?.value ?? '';
    c.value = MULTI.has(cmp) ? (first ? [first] : []) : first;
  }
  if (m.type === 'date') c.value = isoDay(90);
  return c;
}

/** Another metric picked on a condition: keep the family param, operator and value where they still fit. */
export function switchMetric(cond: RuleCondition, next: Metric, prev: Metric | undefined, catalog: AnalyticsCatalog): RuleCondition {
  const c = defaultCondition(next, catalog);
  if (next.family && prev && next.family === prev.family && cond.param) c.param = cond.param;
  if (prev && next.type === prev.type && opsFor(next, catalog).includes(cond.cmp)) {
    c.cmp = cond.cmp;
    c.value = cond.value;
  }
  if (next.windowed && cond.window) {
    c.window = cond.window;
    if (cond.first && next.firstable) c.first = true;
  }
  if (next.asOf && cond.asOf) c.asOf = cond.asOf;
  return c;
}

/** Another operator: a single value becomes a list and back. */
export function switchOp(cond: RuleCondition, cmp: string): RuleCondition {
  const toMulti = MULTI.has(cmp);
  const v = cond.value;
  const value = toMulti && !Array.isArray(v) ? (v === '' ? [] : [v as string | number]) : !toMulti && Array.isArray(v) ? (v[0] ?? '') : v;
  return { ...cond, cmp, value };
}

/** A rule goes to the server only when every condition has a value (and a family param). */
export function ruleComplete(n: RuleNode): boolean {
  if (isGroup(n)) return n.rules.every(ruleComplete);
  if ('param' in n && n.param === '') return false;
  if (Array.isArray(n.value)) return n.value.length > 0;
  return n.value !== '' && n.value !== null && n.value !== undefined && !(typeof n.value === 'number' && Number.isNaN(n.value));
}

export function countConditions(n: RuleNode): number {
  return isGroup(n) ? n.rules.reduce((s, r) => s + countConditions(r), 0) : 1;
}

/** "last 30 days", "1 Mar – 30 Apr 2026", "since 2026-01-01", "until 2026-06-30" */
export function windowLabel(w: RuleWindow): string {
  if ('lastDays' in w) return `last ${w.lastDays} days`;
  if (w.from && w.to) return `${w.from} – ${w.to}`;
  if (w.from) return `since ${w.from}`;
  if (w.to) return `until ${w.to}`;
  return 'all time';
}

/** Whether a window has a first day (then "for the first time" means something). */
export const hasStart = (w: RuleWindow | null | undefined) => !!w && ('lastDays' in w || !!w.from);

/** Drops empty keys the API does not need (window: null, first: false). */
export function cleanRule(g: RuleGroup): RuleGroup {
  const out: RuleGroup = { op: g.op, rules: g.rules.map((r) => (isGroup(r) ? cleanRule(r) : cleanCondition(r))) };
  if (g.negate) out.negate = true;
  if (g.window) out.window = g.window;
  return out;
}
function cleanCondition(c: RuleCondition): RuleCondition {
  const out: RuleCondition = { metric: c.metric, cmp: c.cmp, value: c.value };
  if (c.param) out.param = c.param;
  if (c.window) out.window = c.window;
  if (c.first) out.first = true;
  if (c.asOf) out.asOf = c.asOf;
  return out;
}
