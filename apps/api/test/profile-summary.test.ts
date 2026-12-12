import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { POOL } from '../src/shared/db/tokens.js';
import { createFlow } from './flow.js';
import { buildApp } from './support.js';

let app: NestFastifyApplication;
let pool: Pool;
const flow = createFlow(() => app, 'pr');
let admin: Awaited<ReturnType<typeof flow.newUser>>;

beforeAll(async () => {
  app = await buildApp(inject('databaseUrl'));
  pool = app.get<Pool>(POOL);
  admin = await flow.newUser('admin@example.com');
});
afterAll(() => app.close());

const summary = (extra: object = {}) => ({
  computedAt: new Date().toISOString(), size: 'fish', portfolio: '$1k–10k', tags: ['Aktif trader'],
  activity: { transactions: '100–500', age: '1–2 yıl', months: '6–12' },
  categories: [{ key: 'defi', share: '%40–50' }, { key: 'ai', share: '%10–20' }],
  chains: ['bsc'], suggestions: [{ campaignId: 7, metric: 'AI token oranı', have: '%10–20', need: '%20' }], ...extra,
});

describe('profile summary', () => {
  it('is written by the analysis job, read by its owner only, and gone with the account', async () => {
    const who = await flow.participant();
    const other = await flow.newUser();
    expect((await flow.api('GET', '/me/profile-summary', who.token)).json()).toEqual({ summary: null });

    const put = await flow.api('PUT', '/admin/profile-summaries', admin.accessToken, { items: [{ userId: who.user.id, summary: summary() }, { userId: 999_999, summary: summary() }] });
    expect(put.statusCode, put.body).toBe(204);
    expect((await flow.api('GET', '/me/profile-summary', who.token)).json().summary).toMatchObject({ size: 'fish', tags: ['Aktif trader'], suggestions: [{ campaignId: 7 }] });
    expect((await flow.api('GET', '/me/profile-summary', other.accessToken)).json()).toEqual({ summary: null });
    // a summary for an account that does not exist is dropped, not stored
    // (other test files share the database, so only these two accounts are counted)
    expect((await pool.query('select user_id::int as id from core.profile_summaries where user_id = any($1::bigint[]) order by 1', [[who.user.id, 999_999]])).rows).toEqual([{ id: who.user.id }]);

    // a second batch replaces the first
    await flow.api('PUT', '/admin/profile-summaries', admin.accessToken, { items: [{ userId: who.user.id, summary: summary({ size: 'dolphin' }) }] });
    expect((await flow.api('GET', '/me/profile-summary', who.token)).json().summary.size).toBe('dolphin');

    expect((await flow.api('DELETE', '/me', who.token)).statusCode).toBe(204);
    expect((await pool.query('select count(*)::int as n from core.profile_summaries where user_id = $1', [who.user.id])).rows[0].n).toBe(0);
  });

  it('drops the summary as soon as its owner lets go of a wallet it was measured over', async () => {
    const who = await flow.participant();
    await flow.api('PUT', '/admin/profile-summaries', admin.accessToken, { items: [{ userId: who.user.id, summary: summary() }] });
    expect((await flow.api('GET', '/me/profile-summary', who.token)).json().summary).not.toBeNull();
    expect((await flow.api('DELETE', `/wallets/${who.account.address}`, who.token)).statusCode).toBe(204);
    expect((await flow.api('GET', '/me/profile-summary', who.token)).json()).toEqual({ summary: null });
    const owners = (await flow.api('GET', '/admin/wallet-owners', admin.accessToken)).json().owners as { userId: number }[];
    expect(owners.some((o) => o.userId === who.user.id)).toBe(false);
  });

  it('keeps the writing side closed to people and refuses malformed summaries', async () => {
    const who = await flow.newUser();
    expect((await flow.api('PUT', '/admin/profile-summaries', who.accessToken, { items: [] })).statusCode).toBe(403);
    expect((await flow.api('GET', '/admin/wallet-owners', who.accessToken)).statusCode).toBe(403);
    expect((await flow.api('PUT', '/admin/profile-summaries', admin.accessToken, { items: [{ userId: who.user.id, summary: { size: 'huge' } }] })).statusCode).toBe(422);
  });

  it('tells the analysis job which proven wallets belong to which account', async () => {
    const who = await flow.participant();
    const owners = (await flow.api('GET', '/admin/wallet-owners', admin.accessToken)).json().owners as { userId: number; addresses: string[] }[];
    expect(owners.find((o) => o.userId === who.user.id)?.addresses.map((a) => a.toLowerCase())).toEqual([who.account.address.toLowerCase()]);
    // with the account's email (the analysis merges an old-import person with the same email into it) and name
    expect(owners.find((o) => o.userId === who.user.id)).toMatchObject({ email: expect.stringContaining('@'), nickname: expect.stringMatching(/^Orbi-\d{7}$/) });
  });
});
