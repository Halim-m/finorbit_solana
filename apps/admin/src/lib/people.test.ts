import type { PersonRow } from '@finscope/contracts';
import { describe, expect, it } from 'vitest';
import { collectPeople, peopleCsv } from './people';

const person = (id: number, values: PersonRow['values'] = {}): PersonRow => ({
  personId: id, kind: id % 2 ? 'app' : 'tracked', userId: id % 2 ? id * 10 : null, label: `P${id}`, source: 'app', wallets: [`W${id}a`, `W${id}b`], values,
});

describe('collectPeople', () => {
  it('pages until the total and reports progress', async () => {
    const all = Array.from({ length: 450 }, (_, i) => person(i + 1));
    const seen: [number, number][] = [];
    const calls: number[] = [];
    const { rows, total } = await collectPeople(async (page, size) => {
      calls.push(page);
      return { total: all.length, appUsers: 0, rows: all.slice((page - 1) * size, page * size) };
    }, (d, o) => seen.push([d, o]));
    expect(total).toBe(450);
    expect(rows).toHaveLength(450);
    expect(calls).toEqual([1, 2, 3]);
    expect(seen.at(-1)).toEqual([450, 450]);
  });

  it('stops at the limit', async () => {
    const calls: number[] = [];
    const { rows } = await collectPeople(async (page, size) => {
      calls.push(page);
      return { total: 100_000, appUsers: 0, rows: Array.from({ length: size }, (_, i) => person((page - 1) * size + i)) };
    }, undefined, 500);
    expect(rows).toHaveLength(500);
    expect(calls).toEqual([1, 2, 3]);
  });

  it('stops when a page comes back empty', async () => {
    const { rows } = await collectPeople(async () => ({ total: 10, appUsers: 0, rows: [] }));
    expect(rows).toEqual([]);
  });
});

describe('peopleCsv', () => {
  it('writes identity columns, then the chosen columns under their keys', () => {
    const csv = peopleCsv(['portfolio_usd', 'category[meme].bought_usd'], [person(1, { portfolio_usd: 1500.5, 'category[meme].bought_usd': null }), person(2)]);
    expect(csv.split('\r\n')).toEqual([
      'person_id,kind,label,source,user_id,wallets,portfolio_usd,category[meme].bought_usd',
      '1,app,P1,app,10,W1a W1b,1500.5,',
      '2,tracked,P2,app,,W2a W2b,,',
      '',
    ]);
  });
});
