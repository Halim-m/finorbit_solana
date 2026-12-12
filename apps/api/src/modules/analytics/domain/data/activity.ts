/** One line of English for a person's activity list (console: Person page). */

/** "Abcd…wxyz" */
export const shortAddress = (address: string): string => (address.length > 10 ? `${address.slice(0, 4)}…${address.slice(-4)}` : address);

/** A token amount for reading: grouped, at most 4 decimals (more for tiny amounts, so they do not read as 0). */
export function formatAmount(amount: string | number): string {
  const n = Number(amount);
  if (!Number.isFinite(n)) return String(amount);
  if (n === 0) return '0';
  const abs = Math.abs(n);
  const digits = abs >= 1 ? 4 : Math.min(9, Math.max(4, -Math.floor(Math.log10(abs)) + 3));
  return n.toLocaleString('en-US', { maximumFractionDigits: digits });
}

const symbolOr = (symbol: string | null, mint: string) => symbol || shortAddress(mint);

export function swapSummary(t: { fromAmount: string; toAmount: string; fromMint: string; toMint: string; fromSymbol: string | null; toSymbol: string | null }): string {
  return `Swapped ${formatAmount(t.fromAmount)} ${symbolOr(t.fromSymbol, t.fromMint)} for ${formatAmount(t.toAmount)} ${symbolOr(t.toSymbol, t.toMint)}`;
}

export function transferSummary(t: { direction: string; amount: string; mint: string; symbol: string | null; counterparty: string | null }): string {
  const what = `${formatAmount(t.amount)} ${symbolOr(t.symbol, t.mint)}`;
  const who = t.counterparty ? ` ${t.direction === 'in' ? 'from' : 'to'} ${shortAddress(t.counterparty)}` : '';
  return `${t.direction === 'in' ? 'Received' : 'Sent'} ${what}${who}`;
}
