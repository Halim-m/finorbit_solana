/**
 * Where tracked people come from: wallets trading Solana's trending pools now, and the top holders and top traders of
 * the live campaigns' tokens and of a few majors of the Solana ecosystem. Only wallets that look like people are taken.
 */
export const MAJORS: readonly { symbol: string; mint: string }[] = [
  { symbol: 'JUP', mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN' },
  { symbol: 'BONK', mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263' },
  { symbol: 'WIF', mint: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm' },
  { symbol: 'POPCAT', mint: '7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr' },
  { symbol: 'RAY', mint: '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R' },
  { symbol: 'PYTH', mint: 'HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3' },
  { symbol: 'JTO', mint: 'jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL' },
];

export type TrackSource = 'active_trader' | 'top_holder' | 'top_trader' | 'manual';

export interface Candidate {
  address: string;
  source: TrackSource;
  label: string;
}

/** A top trader with this many trades in one token or more is a market maker or a bot. */
export const TRADER_MAX_TRADES = 1_000;

/** Top traders that look like people: no exchange/bot label from CoinGecko, some trades but not thousands. */
export function personLikeTraders<T extends { label: string | null; type: string | null; buys: number; sells: number }>(traders: readonly T[]): T[] {
  return traders.filter((t) => t.type === null && t.label === null && t.buys + t.sells > 0 && t.buys + t.sells <= TRADER_MAX_TRADES);
}

/** Top holders that look like people: CoinGecko labels exchanges, pools and programs ("Wallet 3" is just a rank). */
export function personLikeHolders<T extends { label: string | null }>(holders: readonly T[]): T[] {
  return holders.filter((h) => h.label === null || /^wallet\s*\d+$/i.test(h.label.trim()));
}

export const label = (symbol: string, source: Exclude<TrackSource, 'manual'>): string =>
  `${symbol || 'Token'} ${source === 'active_trader' ? 'active trader' : source === 'top_holder' ? 'top holder' : 'top trader'}`;

/** One from each list in turn, skipping addresses already taken, until `limit`. */
export function roundRobin(lists: readonly (readonly Candidate[])[], limit: number, taken: ReadonlySet<string> = new Set()): Candidate[] {
  const seen = new Set(taken);
  const out: Candidate[] = [];
  for (let i = 0; out.length < limit && lists.some((l) => l.length > i); i++) {
    for (const list of lists) {
      const c = list[i];
      if (!c || seen.has(c.address)) continue;
      seen.add(c.address);
      out.push(c);
      if (out.length >= limit) break;
    }
  }
  return out;
}
