export type Outcome = 'won' | 'full' | 'done' | 'disqualified';

/** Holding campaigns: what the person held when they joined, the audit trail of the tier they got. */
export interface HoldingSnapshot {
  wallets: string[];
  amount: string;
  priceUsd: string;
  valueUsd: string;
  at: string;
}

export interface Participation {
  id: number;
  campaignId: number;
  userId: number;
  tierId: number | null;
  /** Question ids in the order this person is asked them. */
  questionOrder: number[];
  /** Per question id: shown position i is original option `optionOrders[id][i]`. */
  optionOrders: Record<string, number[]>;
  currentIndex: number;
  servedAt: Date | null;
  lockoutUntil: Date | null;
  wrongAnswers: number;
  completedAt: Date | null;
  outcome: Outcome | null;
  slotNo: number | null;
  flags: string[];
  holding: HoldingSnapshot | null;
}

/** Answers faster than this are not humans reading; they are flagged, not blocked. */
export const FAST_ANSWER_MS = 700;

export interface Randomness {
  /** Uniform integer in [0, max). */
  int(max: number): number;
}

/** Fisher-Yates over 0..n-1. */
export function permutation(n: number, random: Randomness): number[] {
  const order = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = random.int(i + 1);
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  return order;
}

/** Shown option `shown` → the option it was before shuffling; null when out of range. */
export function originalOption(order: number[], shown: number): number | null {
  return Number.isInteger(shown) && shown >= 0 && shown < order.length ? order[shown]! : null;
}
