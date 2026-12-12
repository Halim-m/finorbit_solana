import { BY_KEY } from './catalog.js';
import { formatRule } from './query-text.js';
import { type Condition, isGroup, resolve, type RuleNode, valueKey, type Window } from './rule.js';

/**
 * The tree annotated with each condition's actual value and verdict (port of analytics-core `segments/explain.ts`).
 * `values` maps valueKey(condition, reading) to the person's value, fetched in one query by the caller. Each condition
 * carries the window or day it was actually read in, the group's period included.
 */
export type Explained =
  | (Condition & { actual: unknown; pass: boolean })
  | { op: 'and' | 'or'; negate: boolean; window?: Window; rules: Explained[]; pass: boolean };

export function explain(node: RuleNode, values: ReadonlyMap<string, unknown>, inherited?: Window): Explained {
  if (!isGroup(node)) {
    const reading = resolve(node, inherited);
    const actual = values.get(valueKey(node, reading)) ?? null;
    const { window: _w, asOf: _a, ...rest } = node;
    return {
      ...rest,
      ...(reading.window ? { window: reading.window } : {}),
      ...(reading.asOf ? { asOf: reading.asOf } : {}),
      actual,
      pass: passes(node, actual),
    };
  }
  const window = node.window ?? inherited;
  const rules = node.rules.map((r) => explain(r, values, window));
  const flags = rules.map((r) => r.pass);
  const ok = flags.length ? (node.op === 'and' ? flags.every(Boolean) : flags.some(Boolean)) : true;
  return { op: node.op, negate: node.negate, ...(node.window ? { window: node.window } : {}), rules, pass: node.negate ? !ok : ok };
}

type Leaf = Extract<Explained, { metric: string }>;
export const isLeaf = (node: Explained): node is Leaf => 'metric' in node;

/** Every condition of an explained tree, in order, as the console lists them: the condition's text (with the window
 *  or day it was read in), the person's value, and whether it holds on its own. */
export function flatten(tree: Explained): { text: string; actual: number | string | string[] | null; pass: boolean }[] {
  if (isLeaf(tree)) {
    const { actual, pass, ...condition } = tree;
    return [{ text: formatRule(condition, false), actual: shown(actual), pass }];
  }
  return tree.rules.flatMap(flatten);
}

function shown(value: unknown): number | string | string[] | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number' || typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(String);
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value);
}

const lower = (v: unknown) => String(v).toLowerCase();

/** The compiler's SQL condition mirrored in code, for the explain view and the profile suggestions. */
export function passes(c: Condition, actual: unknown): boolean {
  const m = BY_KEY.get(c.metric)!;
  const v = c.value;
  if (m.type === 'list') {
    const have = new Set(Array.isArray(actual) ? actual.map(String) : []);
    const wanted = Array.isArray(v) ? v.map(String) : [String(v)];
    if (c.cmp === 'has') return have.has(String(v));
    if (c.cmp === 'not_has') return !have.has(String(v));
    if (c.cmp === 'has_any') return wanted.some((x) => have.has(x));
    return wanted.every((x) => have.has(x));
  }
  if (c.cmp === 'in') return actual !== null && actual !== undefined && (v as unknown[]).map(String).includes(String(actual));
  if (c.cmp === 'not_in') return actual === null || actual === undefined || !(v as unknown[]).map(String).includes(String(actual));
  if (actual === null || actual === undefined) return false;
  if (m.type === 'text' && (c.cmp === 'contains' || c.cmp === 'not_contains')) {
    const hit = lower(actual).includes(lower(v));
    return c.cmp === 'contains' ? hit : !hit;
  }
  if (m.type === 'date') {
    const a = (actual instanceof Date ? actual.toISOString() : String(actual)).slice(0, 10);
    return c.cmp === 'before' ? a < String(v) : a >= String(v);
  }
  const a = typeof v === 'number' ? Number(actual) : actual;
  switch (c.cmp) {
    case '=':
      return a === v;
    case '!=':
      return a !== v;
    case '>':
      return (a as number) > (v as number);
    case '>=':
      return (a as number) >= (v as number);
    case '<':
      return (a as number) < (v as number);
    default:
      return (a as number) <= (v as number);
  }
}
