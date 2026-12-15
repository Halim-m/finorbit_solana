import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { POOL } from '../src/shared/db/tokens.js';
import { createFlow } from './flow.js';
import { buildApp } from './support.js';

let app: NestFastifyApplication;
let pool: Pool;
const flow = createFlow(() => app, 'su');
let admin: Awaited<ReturnType<typeof flow.newUser>>;

beforeAll(async () => {
  app = await buildApp(inject('databaseUrl'));
  pool = app.get<Pool>(POOL);
  admin = await flow.newUser('admin@example.com');
});
afterAll(() => app.close());

const TX = '5VERv8NMvzbJMEkV8xnrLkEaWRtSz9CosKDYjCJjBRnbJLgp8uirBgmQpjKhoR4tjF3ZpRzrFmBV6UjKdiSZkQUW';
const ask = (token: string, body: object) => flow.api('POST', '/support', token, body);

describe('support requests', () => {
  it('takes a data correction, lists it for its owner only, and the team reply reaches them as a notification', async () => {
    const a = await flow.newUser();
    const b = await flow.newUser();
    const made = await ask(a.accessToken, { kind: 'data_correction', token: 'NOVA', network: 'Solana', txHash: TX, message: 'Bought $500 of NOVA but my AI share did not move.' });
    expect(made.statusCode, made.body).toBe(201);
    const id = made.json().id as number;
    expect(made.json()).toMatchObject({ kind: 'data_correction', status: 'open', token: 'NOVA', reply: null });

    expect((await flow.api('GET', '/support', a.accessToken)).json().requests).toHaveLength(1);
    expect((await flow.api('GET', '/support', b.accessToken)).json().requests).toHaveLength(0);

    const queue = (await flow.api('GET', '/admin/support?status=open', admin.accessToken)).json();
    expect(queue.requests.find((r: { id: number }) => r.id === id)).toMatchObject({ userId: a.user.id, token: 'NOVA' });

    const answered = await flow.api('POST', `/admin/support/${id}`, admin.accessToken, { status: 'resolved', reply: 'Label fixed, your profile is updated.' });
    expect(answered.json()).toMatchObject({ status: 'resolved', reply: 'Label fixed, your profile is updated.' });
    const inbox = (await flow.api('GET', '/notifications', a.accessToken)).json();
    expect(inbox.unread).toBe(1);
    expect(inbox.notifications[0]).toMatchObject({ kind: 'support_reply', link: '/support/', read: false });
    expect(inbox.notifications[0].body.tr).toContain('Label fixed');
    expect((await flow.api('POST', '/notifications/read', a.accessToken)).statusCode).toBe(204);
    expect((await flow.api('GET', '/notifications', a.accessToken)).json().unread).toBe(0);
    expect((await flow.api('GET', '/notifications', b.accessToken)).json().notifications).toHaveLength(0);
  });

  it('asks for the token on a correction, validates the body and limits a day to five', async () => {
    const a = await flow.newUser();
    expect((await ask(a.accessToken, { kind: 'data_correction', message: 'This token is mislabelled, please look.' })).json()).toEqual({ code: 'token_required' });
    expect((await ask(a.accessToken, { kind: 'complaint', message: 'short' })).statusCode).toBe(422);
    expect((await ask(a.accessToken, { kind: 'suggestion', txHash: '5VERv8', message: 'A suggestion that is long enough.' })).statusCode).toBe(422);
    for (let i = 0; i < 5; i += 1) expect((await ask(a.accessToken, { kind: 'suggestion', message: `Suggestion number ${i} for the team.` })).statusCode).toBe(201);
    const sixth = await ask(a.accessToken, { kind: 'suggestion', message: 'One suggestion too many today.' });
    expect(sixth.statusCode).toBe(429);
    expect(sixth.json()).toEqual({ code: 'support_daily_limit' });
  });

  it('keeps the admin queue closed to people, and erases a person\'s requests and notifications when they delete their account', async () => {
    const a = await flow.newUser();
    expect((await flow.api('GET', '/admin/support', a.accessToken)).statusCode).toBe(403);
    expect((await flow.api('POST', '/admin/support/1', a.accessToken, { status: 'resolved' })).statusCode).toBe(403);
    const made = await ask(a.accessToken, { kind: 'complaint', message: 'Something is wrong with my account.' });
    await flow.api('POST', `/admin/support/${made.json().id}`, admin.accessToken, { status: 'reviewing' });
    expect((await flow.api('DELETE', '/me', a.accessToken)).statusCode).toBe(204);
    const left = await pool.query('select (select count(*)::int from core.support_requests where user_id = $1) as s, (select count(*)::int from core.notifications where user_id = $1) as n', [a.user.id]);
    expect(left.rows[0]).toEqual({ s: 0, n: 0 });
  });
});
