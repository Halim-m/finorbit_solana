import { countBand } from './profile-summary.js';

/** One month of a person's activity: transactions, and traded USD per token category ('uncategorized' when none). */
export interface MonthActivity {
  readonly month: string;
  readonly txCount: number;
  readonly traded: Readonly<Record<string, number>>;
}

export interface TimelineMonth {
  month: string;
  activity: string | null;
  categories: { key: string; share: number }[];
}

const SHOWN = 5;
/** 5-point steps: enough to read a trend, too coarse to work an amount back from */
const step = (ratio: number) => Math.round(ratio * 20) / 20;

/** The last twelve UTC calendar months, oldest first, this one included. */
export function lastMonths(now: Date, count = 12): string[] {
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (count - 1 - i), 1));
    return d.toISOString().slice(0, 7);
  });
}

/**
 * Twelve months of shares for the profile chart (port of app-bridge `timeline.ts`). A month with nothing traded keeps
 * its activity range and shows no categories; "uncategorized" counts toward the month's total but is never shown.
 */
export function buildTimeline(activity: readonly MonthActivity[], now: Date): TimelineMonth[] {
  const byMonth = new Map(activity.map((a) => [a.month, a]));
  return lastMonths(now).map((month) => {
    const a = byMonth.get(month);
    if (!a) return { month, activity: null, categories: [] };
    const total = Object.values(a.traded).reduce((s, v) => s + v, 0);
    const categories =
      total > 0
        ? Object.entries(a.traded)
            .filter(([key]) => key !== 'uncategorized')
            .map(([key, usd]) => ({ key, share: step(usd / total) }))
            .filter((c) => c.share > 0)
            .sort((x, y) => y.share - x.share || x.key.localeCompare(y.key))
            .slice(0, SHOWN)
        : [];
    return { month, activity: a.txCount > 0 ? countBand(a.txCount) : null, categories };
  });
}
