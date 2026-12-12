import { BY_KEY, CATEGORY_KEYS, enumValues, LIST_OPS, type Metric, type MetricType, OPS, PARAM_NAME, paramShapeOk, TX_TYPES } from './catalog.js';
import { closeMatches } from './close-matches.js';

/**
 * The rule tree a segment is stored as (port of analytics-core `segments/rule.ts`), with time windows:
 *
 *    group:     {"op": "and"|"or", "negate": false, "rules": [node, ...], "window"?: Window}
 *    condition: {"metric": "category.bought_usd", "param": "meme", "cmp": ">=", "value": 100,
 *                "window"?: Window, "first"?: true, "asOf"?: "2026-01-31"}
 *
 * A window on a group is a period for everything inside it (the root group's window is the whole segment's period):
 * each condition without its own window reads its numbers within that period where it can. Events (buys, volume,
 * counts) are summed inside it, holdings are read as of its last day, and numbers with no daily history (scores,
 * wallet age…) stay as they are. A window written on a condition itself must fit the metric. `first` means "for the
 * first time within the window": nothing of it before. `asOf` reads holdings as of a past day.
 *
 * A window is the last N days (today included, UTC), a date range, everything since a day, or everything up to a day.
 */

export type Window =
  | { readonly lastDays: number }
  | { readonly from: string; readonly to: string }
  | { readonly from: string; readonly to?: undefined }
  | { readonly from?: undefined; readonly to: string };

export interface Condition {
  metric: string;
  cmp: string;
  value: unknown;
  param: string | null;
  window?: Window;
  first?: boolean;
  asOf?: string;
}

export interface Group {
  op: 'and' | 'or';
  negate: boolean;
  rules: RuleNode[];
  window?: Window;
}

export type RuleNode = Group | Condition;

export const isGroup = (node: RuleNode): node is Group => 'rules' in node;

/** A rule the catalog rejects, with a message fit for the console. */
export class RuleError extends Error {
  override readonly name = 'RuleError';
}

export const MAX_DEPTH = 6;
export const MAX_CONDITIONS = 60;
export const MAX_WINDOW_DAYS = 3650;

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || !DATE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

const repr = (value: unknown) => (typeof value === 'string' ? `'${value}'` : String(value));
const str = (value: unknown) => String(value ?? '').trim();

/** "unknown size_band 'kraken' (did you mean: …)" */
export function unknownValue(kind: string, value: unknown, allowed: readonly string[]): string {
  const close = closeMatches(String(value), allowed, 3, 0.5);
  return `unknown ${kind} '${String(value)}'${close.length ? ` (did you mean: ${close.join(', ')})` : ''}`;
}

function coerce(type: MetricType, cmp: string, value: unknown, errors: Set<string>): unknown {
  if (LIST_OPS.has(cmp)) {
    const items = (Array.isArray(value) ? value : [value]).map(str).filter(Boolean);
    if (!items.length) errors.add('at least one value is needed');
    return items;
  }
  if (type === 'date') {
    const text = str(value);
    if (!isIsoDate(text)) errors.add(`a date was expected (YYYY-MM-DD): ${repr(value)}`);
    return text;
  }
  if (type === 'list' || type === 'text' || type === 'enum') return str(value);
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : Number.NaN;
  if (typeof value === 'boolean' || !Number.isFinite(n)) {
    errors.add(`a number was expected: ${repr(value)}`);
    return value;
  }
  return n;
}

function parseWindow(raw: unknown, errors: Set<string>): Window | undefined {
  if (raw === undefined || raw === null) return undefined;
  const w = raw as Record<string, unknown>;
  if (typeof raw === 'object' && 'lastDays' in w) {
    const days = Number(w.lastDays);
    if (!Number.isInteger(days) || days < 1 || days > MAX_WINDOW_DAYS) {
      errors.add(`window: the number of days must be between 1 and ${MAX_WINDOW_DAYS}`);
      return undefined;
    }
    return { lastDays: days };
  }
  if (typeof raw === 'object' && ('from' in w || 'to' in w)) {
    const has = (v: unknown) => v !== undefined && v !== null && v !== '';
    const from = has(w.from) ? w.from : undefined;
    const to = has(w.to) ? w.to : undefined;
    if ((from === undefined && to === undefined) || (from !== undefined && !isIsoDate(from)) || (to !== undefined && !isIsoDate(to))) {
      errors.add('window: a start or end date is needed (YYYY-MM-DD)');
      return undefined;
    }
    if (from !== undefined && to !== undefined) {
      if (from > to) {
        errors.add('window: the start cannot be after the end');
        return undefined;
      }
      return { from, to };
    }
    return from !== undefined ? { from } : { to: to as string };
  }
  errors.add('window: last N days or a date range');
  return undefined;
}

function checkEnum(m: Metric, value: unknown): string | null {
  const allowed = enumValues(m);
  const values = (Array.isArray(value) ? value : [value]).map(String);
  if (allowed) {
    const bad = values.find((v) => !allowed.includes(v));
    return bad === undefined ? null : unknownValue(m.key, bad, allowed);
  }
  // top_protocol: the DEXes are a data question; only the shape is checked here
  const bad = values.find((v) => !paramShapeOk('protocol', v));
  return bad === undefined ? null : `${m.label}: not a DEX name: ${repr(bad)}`;
}

function parseCondition(raw: Record<string, unknown>, inherited: Window | undefined, errors: Set<string>): Condition {
  const metricKey = str(raw.metric);
  const cmp = str(raw.cmp);
  const param = raw.param === undefined || raw.param === null || raw.param === '' ? null : str(raw.param);
  const node: Condition = { metric: metricKey, cmp, value: raw.value ?? null, param };
  // the first problem of a condition is the one reported
  const own = new Set<string>();
  const fail = (message: string) => {
    errors.add(message);
    return node;
  };
  const m: Metric | undefined = BY_KEY.get(metricKey);
  if (!m) return fail(`unknown metric: ${metricKey}`);
  if (!OPS[m.type].includes(cmp)) return fail(`${m.label}: '${cmp}' cannot be used (${OPS[m.type].join(', ')})`);
  if (m.family && !param) return fail(`${m.label}: a ${PARAM_NAME[m.family]} must be chosen`);
  if (!m.family && param) return fail(`${m.label}: takes no parameter`);
  if (m.family && param && !paramShapeOk(m.family, param)) {
    if (m.family === 'category') return fail(unknownValue('category', param, CATEGORY_KEYS));
    if (m.family === 'txtype') return fail(unknownValue('transaction type', param, TX_TYPES));
    return fail(m.family === 'token' ? `not a Solana mint: ${repr(param)}` : `not a DEX name: ${repr(param)}`);
  }
  node.value = coerce(m.type, cmp, raw.value, own);
  if (own.size) return fail([...own][0]!);
  if (m.type === 'enum') {
    const problem = checkEnum(m, node.value);
    if (problem) return fail(problem);
  }

  const window = parseWindow(raw.window, own);
  if (own.size) return fail([...own][0]!);
  if (window) {
    if (!m.windowed) return fail(`${m.label}: takes no time window`);
    node.window = window;
  }
  if (raw.asOf !== undefined && raw.asOf !== null && raw.asOf !== '') {
    if (!m.asOf) return fail(`${m.label}: cannot be read on a past day (ASOF)`);
    if (!isIsoDate(raw.asOf)) return fail(`a date was expected (YYYY-MM-DD): ${repr(raw.asOf)}`);
    if (window) return fail(`${m.label}: a time window and a past day (ASOF) cannot be used together`);
    node.asOf = raw.asOf;
  }
  if (raw.first === true) {
    if (!m.firstable) return fail(`${m.label}: "for the first time" (FIRST) cannot be used`);
    const effective = resolve(node, inherited).window;
    if (!effective) return fail(`${m.label}: "for the first time" (FIRST) needs a time window`);
    if (!windowHasStart(effective)) return fail(`${m.label}: "for the first time" (FIRST) needs a window with a start`);
    node.first = true;
  }
  return node;
}

function parseGroup(raw: Record<string, unknown>, inherited: Window | undefined, errors: Set<string>): Group {
  const op = raw.op === undefined || raw.op === null ? 'and' : raw.op;
  if (op !== 'and' && op !== 'or') errors.add("a group's operator must be 'and' or 'or'");
  const group: Group = { op: op === 'or' ? 'or' : 'and', negate: raw.negate === true, rules: [] };
  const own = parseWindow(raw.window, errors);
  if (own) group.window = own;
  const items = Array.isArray(raw.rules) ? raw.rules : [];
  for (const item of items) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      errors.add('a rule item must be a group or a condition');
      continue;
    }
    // explicit dispatch: anything with "rules" is a group
    const child = item as Record<string, unknown>;
    group.rules.push('rules' in child ? parseGroup(child, own ?? inherited, errors) : parseCondition(child, own ?? inherited, errors));
  }
  return group;
}

function measure(node: RuleNode, depth = 1): [depth: number, conditions: number] {
  if (!isGroup(node)) return [depth - 1, 1];
  let deepest = depth;
  let total = 0;
  for (const child of node.rules) {
    const [d, n] = measure(child, depth + 1);
    deepest = Math.max(deepest, d);
    total += n;
  }
  return [deepest, total];
}

/** Validates a stored or submitted rule against the catalog; throws RuleError with every problem found. */
export function parseRule(data: unknown): Group {
  const errors = new Set<string>();
  const raw = data && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>) : {};
  const group = parseGroup(raw, undefined, errors);
  if (errors.size) throw new RuleError([...errors].sort().join('; '));
  const [depth, count] = measure(group);
  if (depth > MAX_DEPTH) throw new RuleError(`groups may nest at most ${MAX_DEPTH} levels deep`);
  if (count > MAX_CONDITIONS) throw new RuleError(`at most ${MAX_CONDITIONS} conditions`);
  return group;
}

/** A window with a first day ("first time" needs one: nothing of it before that day). */
export const windowHasStart = (w: Window): boolean => 'lastDays' in w || w.from !== undefined;

/** What a condition actually reads. */
export interface Reading {
  readonly window?: Window | undefined;
  readonly asOf?: string | undefined;
}

/** How a period reaches a metric: its events are counted inside it ('window'), its holdings are read as of the
 *  period's last day ('asOf'), or it has no daily history and stays as it is ('none'). */
export function periodEffect(metric: Pick<Metric, 'windowed' | 'asOf'>): 'window' | 'asOf' | 'none' {
  return metric.windowed ? 'window' : metric.asOf ? 'asOf' : 'none';
}

/** The window or past day one condition is evaluated in: its own window or past day, else the nearest group's
 *  period as far as the metric can take it (holdings as of the period's last day; "last N days" and "since" end
 *  today, so holdings stay current). */
export function resolve(c: Pick<Condition, 'metric' | 'window' | 'asOf'>, inherited?: Window): Reading {
  if (c.window) return { window: c.window };
  if (c.asOf) return { asOf: c.asOf };
  const m = BY_KEY.get(c.metric);
  if (!inherited || !m) return {};
  const effect = periodEffect(m);
  if (effect === 'window') return { window: inherited };
  if (effect === 'asOf' && !('lastDays' in inherited) && inherited.to !== undefined) return { asOf: inherited.to };
  return {};
}

/** Every condition in the tree with what it is evaluated in (its own window or day, else the nearest group's). */
export function conditions(node: RuleNode, inherited?: Window): ({ condition: Condition } & Reading)[] {
  if (!isGroup(node)) return [{ condition: node, ...resolve(node, inherited) }];
  return node.rules.flatMap((r) => conditions(r, node.window ?? inherited));
}

export const windowKey = (w: Window): string => ('lastDays' in w ? `${w.lastDays}d` : `${w.from ?? ''}..${w.to ?? ''}`);

/** Stable key of one condition's value, window and day included: two conditions with the same key read the same
 *  number. Without a reading, the condition's own window and day. */
export function valueKey(c: Pick<Condition, 'metric' | 'param' | 'window' | 'asOf' | 'first'>, reading?: Reading): string {
  const base = `${c.metric}|${c.param ?? ''}`;
  const { window: w, asOf } = reading ?? { window: c.window, asOf: c.asOf };
  return `${base}${w ? `|${windowKey(w)}` : ''}${c.first ? '|first' : ''}${asOf ? `|@${asOf}` : ''}`;
}
