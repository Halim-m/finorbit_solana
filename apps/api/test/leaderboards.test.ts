import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { POOL } from '../src/shared/db/tokens.js';
import { createFlow } from './flow.js';
import { buildApp } from './support.js';
import { defaultNickname } from '../src/modules/identity/domain/nickname.js';

let app: NestFastifyApplication;
let pool: Pool;
const flow = createFlow(() => app, 'lb');
let admin: Awaited<ReturnType<typeof flow.newUser>>;

beforeAll(async () => {
  app = await buildApp(inject('databaseUrl'));
  pool = app.get<Pool>(POOL);
  admin = await flow.newUser('admin@example.com');
});
afterAll(() => app.close());

const board = (extra: object = {}) => ({
  key: `swaps-${Math.random().toString(36).slice(2, 8)}`, title: { tr: 'En çok swap', en: 'Most swaps' }, kind: 'metric',
  metric: 'txtype.tx_count|swap|', unit: { tr: 'swap', en: 'swaps' }, enabled: true, position: 1, ...extra,
});

describe('leaderboards', () => {
  it('starts with the top earners board, and the team adds a metric board that the analysis fills', async () => {
    const a = await flow.participant();
    const b = await flow.participant();
    const list = (await flow.api('GET', '/leaderboards', a.token)).json().boards as { id: number; key: string }[];
    expect(list.find((x) => x.key === 'earned')).toBeTruthy();

    const made = await flow.api('PUT', '/admin/leaderboards/0', admin.accessToken, board());
    expect(made.statusCode, made.body).toBe(200);
    const id = made.json().id as number;
    expect((await flow.api('GET', '/leaderboards', a.token)).json().boards.map((x: { id: number }) => x.id)).toContain(id);

    // empty until the analysis writes scores
    expect((await flow.api('GET', `/leaderboards/${id}`, a.token)).json()).toMatchObject({ top: [], me: null });
    const put = await flow.api('PUT', `/admin/leaderboards/${id}/scores`, admin.accessToken, { scores: [{ userId: a.user.id, score: 412 }, { userId: b.user.id, score: 96.5 }, { userId: a.user.id + 99999, score: 1 }, { userId: admin.user.id, score: 0 }] });
    expect(put.statusCode, put.body).toBe(204);

    const asB = (await flow.api('GET', `/leaderboards/${id}`, b.token)).json();
    expect(asB.top.map((r: { score: string }) => r.score)).toEqual(['412', '96.5']);
    expect(asB.top[0].label).toBe(defaultNickname(a.user.id));
    expect(asB.me).toEqual({ rank: 2, score: '96.5' });
    expect((await flow.api('GET', `/leaderboards/${id}`, admin.accessToken)).json().me).toBeNull();

    // a second batch replaces the first; a nickname replaces the address
    await flow.api('PATCH', '/me', a.token, { nickname: 'Kripto Kedi' });
    await flow.api('PUT', `/admin/leaderboards/${id}/scores`, admin.accessToken, { scores: [{ userId: b.user.id, score: 10 }, { userId: a.user.id, score: 5 }] });
    const after = (await flow.api('GET', `/leaderboards/${id}`, a.token)).json();
    expect(after.top.map((r: { label: string }) => r.label)).toEqual([defaultNickname(b.user.id), 'Kripto Kedi']);

    // a disabled board disappears for people; deleting the account removes the scores
    await flow.api('PUT', `/admin/leaderboards/${id}`, admin.accessToken, board({ key: made.json().key, enabled: false }));
    expect((await flow.api('GET', `/leaderboards/${id}`, a.token)).statusCode).toBe(404);
    await flow.api('PUT', `/admin/leaderboards/${id}`, admin.accessToken, board({ key: made.json().key }));
    expect((await flow.api('DELETE', '/me', a.token)).statusCode).toBe(204);
    expect((await pool.query('select count(*)::int as n from core.leaderboard_scores where user_id = $1', [a.user.id])).rows[0].n).toBe(0);
  });

  it('validates boards, keeps keys unique, refuses scores for the earned board and stays closed to people', async () => {
    const who = await flow.newUser();
    expect((await flow.api('PUT', '/admin/leaderboards/0', who.accessToken, board())).statusCode).toBe(403);
    expect((await flow.api('PUT', '/admin/leaderboards/0', admin.accessToken, board({ metric: null }))).json()).toEqual({ code: 'metric_required' });
    const first = await flow.api('PUT', '/admin/leaderboards/0', admin.accessToken, board());
    const dup = await flow.api('PUT', '/admin/leaderboards/0', admin.accessToken, board({ key: first.json().key }));
    expect(dup.statusCode).toBe(409);
    const earned = (await flow.api('GET', '/admin/leaderboards', admin.accessToken)).json().boards.find((x: { key: string }) => x.key === 'earned');
    expect((await flow.api('PUT', `/admin/leaderboards/${earned.id}/scores`, admin.accessToken, { scores: [] })).json()).toEqual({ code: 'not_a_metric_board' });
    expect((await flow.api('GET', `/leaderboards/${earned.id}`, who.accessToken)).statusCode).toBe(200);
    expect((await flow.api('PUT', '/admin/leaderboards/0', admin.accessToken, board({ key: 'X' }))).statusCode).toBe(422);
  });
});
