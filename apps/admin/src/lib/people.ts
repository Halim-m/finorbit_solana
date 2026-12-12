import type { PeopleQueryResult, PersonRow } from '@finscope/contracts';
import { toCsv } from './format';

export const EXPORT_LIMIT = 5000;
export const EXPORT_PAGE = 200;

/**
 * Pages through a people query until `limit` rows (or the end). `fetchPage(page, size)` is the query with everything
 * else fixed; `onProgress` hears how far it got.
 */
export async function collectPeople(
  fetchPage: (page: number, size: number) => Promise<PeopleQueryResult>,
  onProgress: (done: number, of: number) => void = () => undefined,
  limit = EXPORT_LIMIT,
): Promise<{ rows: PersonRow[]; total: number }> {
  const rows: PersonRow[] = [];
  for (let page = 1; ; page++) {
    const r = await fetchPage(page, EXPORT_PAGE);
    rows.push(...r.rows);
    onProgress(Math.min(rows.length, limit), Math.min(r.total, limit));
    if (!r.rows.length || rows.length >= Math.min(r.total, limit)) return { rows: rows.slice(0, limit), total: r.total };
  }
}

/** People as CSV: who they are, then the chosen columns under their keys (raw numbers, not formatted). */
export function peopleCsv(columns: string[], rows: PersonRow[]): string {
  const header = ['person_id', 'kind', 'label', 'source', 'user_id', 'wallets', ...columns];
  return toCsv(header, rows.map((r) => [r.personId, r.kind, r.label, r.source, r.userId, r.wallets, ...columns.map((c) => r.values[c] ?? null)]));
}
