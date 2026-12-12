import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { POOL } from '../src/shared/db/tokens.js';
import { createFlow } from './flow.js';
import { buildApp } from './support.js';

const INTERNAL = 'internal-token-of-at-least-32-characters!!';
let app: NestFastifyApplication;
let pool: Pool;
const flow = createFlow(() => app, 'in');
let admin: Awaited<ReturnType<typeof flow.newUser>>;

beforeAll(async () => {
  app = await buildApp(inject('databaseUrl'), { INTERNAL_ADMIN_TOKEN: INTERNAL });
  pool = app.get<Pool>(POOL);
  admin = await flow.newUser('admin@example.com');
});
afterAll(() => app.close());

const internal = (url: string, method: 'GET' | 'POST' | 'PUT' = 'GET', payload?: unknown) =>
  app.inject({ method, url, headers: { 'x-internal-admin': INTERNAL, 'x-forwarded-for': '10.30.0.1' }, ...(payload === undefined ? {} : { payload: payload as object }) });

describe('internal admin access (the analytics panel calling on an admin\'s behalf)', () => {
  it('opens the admin API with the shared secret and refuses a wrong one', async () => {
    expect((await internal('/admin/campaigns')).statusCode).toBe(200);
    const wrong = await app.inject({ method: 'GET', url: '/admin/campaigns', headers: { 'x-internal-admin': 'x'.repeat(INTERNAL.length) } });
    expect(wrong.statusCode).toBe(403);
    expect((await app.inject({ method: 'GET', url: '/admin/campaigns' })).statusCode).toBe(401);
  });
});

describe('campaign content', () => {
  it('stores intro sections, shows them to participants and locks them on publish', async () => {
    const who = await flow.participant();
    await pool.query('update core.users set onboarded_at = now() where id = $1', [who.user.id]);
    const content = [{ title: { tr: 'Giriş', en: 'Intro' }, body: { tr: 'Metin', en: 'Text' }, videoUrl: 'https://example.com/v.mp4' }];
    const { id, published } = await flow.createAndPublish(admin.accessToken, { content, eligible: [{ address: who.account.address, tierPosition: 0 }] });
    expect(published.json().content).toEqual(content);
    const seen = (await flow.api('GET', `/campaigns/${id}`, who.token)).json();
    expect(seen.content).toEqual(content);
    // the list stays light: no intro text there
    const list = (await flow.api('GET', '/campaigns', who.token)).json();
    expect(list.campaigns.find((c: { id: number }) => c.id === id).content).toBeUndefined();
    await expect(pool.query('delete from core.campaign_content where campaign_id = $1', [id])).rejects.toThrow('campaign_locked');
  });
});

describe('insights', () => {
  it('reports the platform, one campaign\'s funnel and the users', async () => {
    const people = await Promise.all([flow.participant(), flow.participant(), flow.participant()]);
    await pool.query('update core.users set onboarded_at = now() where id = any($1)', [people.map((p) => p.user.id)]);
    const { id } = await flow.createAndPublish(admin.accessToken, {
      tiers: [{ name: 'Gold', rewardPerUser: '10', maxWinners: 1 }],
      eligible: people.map((p) => ({ address: p.account.address, tierPosition: 0 })),
    });
    for (const p of people) await flow.api('POST', `/campaigns/${id}/join`, p.token);
    await flow.play(people[0]!.token, id);
    await flow.play(people[1]!.token, id, { wrongFirst: true }); // started, got locked out, never finished

    const stats = (await internal('/admin/stats')).json();
    expect(stats.totals.users).toBeGreaterThanOrEqual(3);
    expect(stats.funnel.map((f: { step: string }) => f.step)).toEqual(['Kayıt', 'Cüzdan doğruladı', 'Tanıtımı çözdü (aktif)', 'Bir kampanyaya katıldı', 'Kazandı']);
    expect(stats.signups).toHaveLength(30);

    const t = (await internal(`/admin/campaigns/${id}/tracking`)).json();
    expect(t.eligibleWallets).toBe(3);
    expect(t.tiers).toEqual([{ name: 'Gold', maxWinners: 1, filled: 1, eligible: 3 }]);
    expect(t.funnel).toMatchObject({ joined: 3, started: 2, finished: 1, won: 1, wrong_answers: 1 });
    expect(t.participants[0]).toMatchObject({ outcome: 'won', slotNo: 1, tier: 'Gold' });
    expect((await internal('/admin/campaigns/999999/tracking')).statusCode).toBe(404);

    const users = (await internal(`/admin/users?q=${encodeURIComponent(people[0]!.user.email ?? '')}`)).json();
    expect(users.users[0]).toMatchObject({ id: people[0]!.user.id, wallets: 1, participations: 1, wins: 1 });
    // banning stops the person at the door
    expect((await internal(`/admin/users/${people[2]!.user.id}/status`, 'POST', { status: 'banned' })).statusCode).toBe(200);
    expect((await flow.api('GET', '/me', people[2]!.token)).statusCode).toBe(403);
  });
});
