import { TOKEN_CATEGORIES } from '../categories.js';
import { BY_KEY } from './catalog.js';
import { type Explained, isLeaf } from './explain.js';
import type { TimelineMonth } from './timeline.js';

/**
 * What a person may see about themselves in the app's "My profile" (port of app-bridge `profile-summary.ts`): ranges
 * and ratios, never exact amounts. The profiles job turns a person's metrics into this small, display-ready summary
 * and writes it through the profile module. Pure, so it is tested without a database.
 */

const NUMERIC = new Set(['usd', 'count', 'days', 'pct', 'score']);
export const TAG_SCORE = 0.6;
/** English tags; the app shows them as they are (and translates them for Turkish). */
const TAGS: readonly [column: string, label: string][] = [
  ['score_trader', 'Active trader'],
  ['score_defi_native', 'DeFi user'],
  ['score_holder', 'Long-term holder'],
  ['score_degen', 'Degen'],
];
export const AI_TAG = 'AI enthusiast';

const band = (steps: readonly [limit: number, label: string][], top: string) => (v: number | null | undefined) => {
  if (v === null || v === undefined || Number.isNaN(v)) return null;
  for (const [limit, label] of steps) if (v < limit) return label;
  return top;
};

export const usdBand = band(
  [
    [100, '<$100'],
    [1_000, '$100–1k'],
    [10_000, '$1k–10k'],
    [100_000, '$10k–100k'],
  ],
  '$100k+',
);
export const countBand = band(
  [
    [10, '<10'],
    [50, '10–50'],
    [100, '50–100'],
    [500, '100–500'],
    [1000, '500–1000'],
  ],
  '1000+',
);
export const daysBand = band(
  [
    [90, '<3 months'],
    [365, '3–12 months'],
    [730, '1–2 years'],
    [1460, '2–4 years'],
  ],
  '4+ years',
);
export const monthsBand = band(
  [
    [3, '<3'],
    [6, '3–6'],
    [12, '6–12'],
    [24, '12–24'],
  ],
  '24+',
);

/** A 0–1 ratio in ten-point steps: 0.14 -> '10–20%'. */
export function shareBand(ratio: number | null | undefined): string | null {
  if (ratio === null || ratio === undefined || Number.isNaN(ratio)) return null;
  if (ratio < 0.1) return '<10%';
  const low = Math.min(Math.trunc(ratio * 10), 9) * 10;
  return `${low}–${low + 10}%`;
}

function bandFor(kind: string, value: number): string | null {
  if (kind === 'usd') return usdBand(value);
  if (kind === 'count') return countBand(value);
  if (kind === 'days') return daysBand(value);
  return shareBand(value);
}

/** Python's format(value, ',.0f'): round half to even, thousands separated by commas. */
function grouped(value: number): string {
  const floor = Math.floor(value);
  const rounded = value - floor === 0.5 ? (floor % 2 === 0 ? floor : floor + 1) : Math.round(value);
  const sign = rounded < 0 ? '-' : '';
  return sign + String(Math.abs(rounded)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export function needText(kind: string, value: number): string {
  if (kind === 'usd') return `$${grouped(value)}`;
  if (kind === 'days') return `${grouped(value)} days`;
  if (kind === 'pct' || kind === 'score') return `${grouped(value * 100).replaceAll(',', '')}%`;
  return grouped(value);
}

type Leaf = Extract<Explained, { metric: string }>;

const CATEGORY_LABEL = new Map<string, string>(TOKEN_CATEGORIES.map((c) => [c.key, c.label]));
const shortMint = (mint: string) => (mint.length > 12 ? `${mint.slice(0, 4)}…${mint.slice(-4)}` : mint);

/** "Bought (USD) · Meme", "Transactions · swap", "Held (USD) · JUPy…DvCN" (at most 80 characters). */
export function metricLabel(c: Pick<Leaf, 'metric' | 'param'>): string {
  const m = BY_KEY.get(c.metric)!;
  if (!c.param) return m.label.slice(0, 80);
  const param = m.family === 'category' ? (CATEGORY_LABEL.get(c.param) ?? c.param) : m.family === 'token' ? shortMint(c.param) : c.param;
  return `${m.label} · ${param}`.slice(0, 80);
}

/** The unmet conditions of an AND tree, or null when something that is not a "get more of X" number is in the way:
 *  an OR that fails, a negation, a text or list condition, an upper bound. */
export function failingLeaves(tree: Explained): Leaf[] | null {
  if (isLeaf(tree)) {
    if (tree.pass) return [];
    const m = BY_KEY.get(tree.metric)!;
    if (!NUMERIC.has(m.type) || (tree.cmp !== '>' && tree.cmp !== '>=') || tree.actual === null || tree.actual === undefined) return null;
    return [tree];
  }
  if (tree.negate || (tree.op === 'or' && !tree.pass)) return tree.pass ? [] : null;
  const out: Leaf[] = [];
  for (const child of tree.rules) {
    const part = failingLeaves(child);
    if (part === null) return null;
    out.push(...part);
  }
  return out;
}

export interface Suggestion {
  readonly campaignId: number;
  readonly metric: string;
  readonly have: string;
  readonly need: string;
}

/** The easiest tier to reach: fewest unmet numbers, then the unmet number closest to its target. */
export function suggestion(campaignId: number, trees: readonly Explained[]): Suggestion | null {
  let best: { count: number; closeness: number; leaf: Leaf } | null = null;
  for (const tree of trees) {
    const leaves = failingLeaves(tree);
    if (!leaves?.length) continue;
    for (const leaf of leaves) {
      const target = Number(leaf.value);
      const closeness = target ? Number(leaf.actual) / target : 0;
      if (!best || leaves.length < best.count || (leaves.length === best.count && closeness > best.closeness)) {
        best = { count: leaves.length, closeness, leaf };
      }
    }
  }
  if (!best) return null;
  const kind = BY_KEY.get(best.leaf.metric)!.type;
  return {
    campaignId,
    metric: metricLabel(best.leaf),
    have: bandFor(kind, Number(best.leaf.actual)) ?? '—',
    need: needText(kind, Number(best.leaf.value)),
  };
}

const n = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
type Size = 'shrimp' | 'fish' | 'dolphin' | 'whale';
const SIZES = new Set<string>(['shrimp', 'fish', 'dolphin', 'whale']);

export interface ProfileSummaryData {
  computedAt: string;
  size: Size | null;
  portfolio: string | null;
  tags: string[];
  activity: { transactions: string | null; age: string | null; months: string | null };
  categories: { key: string; share: string }[];
  chains: string[];
  suggestions: Suggestion[];
  timeline?: TimelineMonth[];
}

/** `metrics`: one analytics_person_metrics row (snake case keys, null when the person has none yet);
 *  `categoryHeld`: USD held per token category at the latest close. */
export function buildSummary(
  metrics: Readonly<Record<string, unknown>> | null,
  categoryHeld: Readonly<Record<string, number>>,
  suggestions: readonly Suggestion[],
  now: Date,
  timeline?: readonly TimelineMonth[],
): ProfileSummaryData {
  const row = metrics ?? {};
  const portfolio = Number(row.portfolio_usd ?? 0) || 0;
  const shares = Object.entries(categoryHeld)
    .filter(([, v]) => portfolio > 0 && v > 0)
    .map(([k, v]) => [k, v / portfolio] as const)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6);
  const categories = shares.filter(([, r]) => r >= 0.01).map(([key, r]) => ({ key, share: shareBand(r)! }));
  const tags = TAGS.filter(([column]) => (Number(row[column] ?? 0) || 0) >= TAG_SCORE).map(([, label]) => label);
  if ((new Map(shares).get('ai') ?? 0) >= 0.1) tags.push(AI_TAG);
  const size = typeof row.size_band === 'string' && SIZES.has(row.size_band) ? (row.size_band as Size) : null;
  return {
    computedAt: now.toISOString(),
    size: metrics ? size : null,
    portfolio: metrics && row.portfolio_usd !== null && row.portfolio_usd !== undefined ? usdBand(portfolio) : null,
    tags: tags.slice(0, 8),
    activity: {
      transactions: countBand(n(row.tx_count)),
      age: daysBand(n(row.wallet_age_days)),
      months: monthsBand(n(row.active_months)),
    },
    categories,
    chains: [],
    suggestions: suggestions.slice(0, 10),
    ...(timeline ? { timeline: [...timeline] } : {}),
  };
}
