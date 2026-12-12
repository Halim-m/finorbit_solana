/** Counts leave the server as ranges: a person sees roughly how much was imported, never the exact figure. */
export function tradeBand(n: number | null): string | null {
  if (n === null) return null;
  for (const [limit, label] of [[10, '<10'], [50, '10–50'], [100, '50–100'], [500, '100–500'], [1000, '500–1000']] as const) if (n < limit) return label;
  return '1000+';
}
