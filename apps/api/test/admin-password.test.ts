import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterEach, describe, expect, inject, it } from 'vitest';
import { buildApp } from './support.js';

let app: NestFastifyApplication | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

const PASSWORD = 'correct horse battery staple';
let ip = 0;
const login = (a: NestFastifyApplication, password: string) =>
  a.inject({ method: 'POST', url: '/auth/admin', payload: { password }, headers: { 'x-forwarded-for': `10.7.0.${++ip}` } });

describe('admin password sign-in', () => {
  it('does not exist unless a password and an admin email are configured', async () => {
    app = await buildApp(inject('databaseUrl'));
    expect((await login(app, PASSWORD)).statusCode).toBe(404);
  });

  it('stays closed while the configured password is shorter than 16 characters', async () => {
    app = await buildApp(inject('databaseUrl'), { ADMIN_PASSWORD: 'only-15-chars!!', ADMIN_EMAILS: 'boss@example.com' });
    expect((await login(app, 'only-15-chars!!')).statusCode).toBe(404);
  });

  it('signs in as the first admin email with the right password and opens the admin API', async () => {
    app = await buildApp(inject('databaseUrl'), { ADMIN_PASSWORD: PASSWORD, ADMIN_EMAILS: 'boss@example.com, other@example.com' });
    const wrong = await login(app, `${PASSWORD}!`);
    expect(wrong.statusCode).toBe(401);
    expect(wrong.json()).toEqual({ code: 'invalid_admin_password' });

    const ok = await login(app, PASSWORD);
    expect(ok.statusCode).toBe(200);
    expect(ok.json().user).toMatchObject({ email: 'boss@example.com', providers: ['admin'] });
    const list = await app.inject({ method: 'GET', url: '/admin/campaigns', headers: { authorization: `Bearer ${ok.json().accessToken}` } });
    expect(list.statusCode).toBe(200);
  });

  it('signs the jury in read-only: views and analysis open, nothing that saves, publishes, pays or lists people', async () => {
    const JURY = 'judges see everything, change nothing';
    app = await buildApp(inject('databaseUrl'), { ADMIN_PASSWORD: PASSWORD, ADMIN_EMAILS: 'boss@example.com', JURY_PASSWORD: JURY });
    const boss = (await login(app, PASSWORD)).json().accessToken as string;
    const jury = await login(app, JURY);
    expect(jury.statusCode, jury.body).toBe(200);
    expect(jury.json().user).toMatchObject({ email: 'jury@finorbit.invalid', providers: ['admin'] });
    const token = jury.json().accessToken as string;
    const call = (method: 'GET' | 'POST' | 'PUT', url: string, as = token, payload?: object) =>
      app!.inject({ method, url, headers: { authorization: `Bearer ${as}` }, ...(payload ? { payload } : {}) });

    expect((await call('GET', '/admin/whoami')).json()).toEqual({ role: 'jury' });
    // statistics are open to the jury, the emails in them are not
    const adminStats = (await call('GET', '/admin/stats', boss)).json() as { recent: { email: string | null }[] };
    expect(adminStats.recent.some((r) => r.email === 'boss@example.com')).toBe(true);
    const juryStats = (await call('GET', '/admin/stats')).json() as { recent: { email: string | null }[] };
    expect(juryStats.recent.length).toBe(adminStats.recent.length);
    expect(juryStats.recent.every((r) => r.email === null)).toBe(true);
    expect((await call('GET', '/admin/whoami', boss)).json()).toEqual({ role: 'admin' });
    expect((await call('GET', '/admin/campaigns')).statusCode).toBe(200);
    const id = (await call('PUT', '/admin/campaigns/0', boss, { title: { tr: 'Jüri', en: 'Jury' }, isOnboarding: false, penaltySeconds: 30, eligibility: 'list', tiers: [], content: [], questions: [] })).json().id as number;
    expect((await call('GET', `/admin/campaigns/${id}`)).statusCode).toBe(200);
    expect((await call('GET', `/admin/campaigns/${id}/payout`)).statusCode).toBe(200);
    expect((await call('GET', `/admin/campaigns/${id}/winners`)).statusCode).toBe(200);

    for (const [method, url] of [
      ['PUT', `/admin/campaigns/${id}`], ['POST', `/admin/campaigns/${id}/publish`], ['POST', `/admin/campaigns/${id}/close`],
      ['POST', `/admin/campaigns/${id}/payout/prepare`], ['POST', `/admin/campaigns/${id}/payout/fund-check`],
      ['POST', '/admin/campaigns/from-coingecko'], ['GET', '/admin/users'], ['GET', '/admin/wallet-owners'],
    ] as const) {
      const res = await call(method, url, token, method === 'GET' ? undefined : { coinId: 'bonk' });
      expect([res.statusCode, res.json()], `${method} ${url}`).toEqual([403, { code: 'read_only' }]);
    }
  });

  it('keeps the jury password off when it is not configured', async () => {
    app = await buildApp(inject('databaseUrl'), { ADMIN_PASSWORD: PASSWORD, ADMIN_EMAILS: 'boss@example.com' });
    expect((await login(app, 'judges see everything, change nothing')).json()).toEqual({ code: 'invalid_admin_password' });
  });

  it('slows guessing down per address', async () => {
    app = await buildApp(inject('databaseUrl'), { ADMIN_PASSWORD: PASSWORD, ADMIN_EMAILS: 'boss@example.com' });
    const codes: number[] = [];
    for (let i = 0; i < 9; i++) {
      const res = await app.inject({ method: 'POST', url: '/auth/admin', payload: { password: 'nope' }, headers: { 'x-forwarded-for': '10.8.8.8' } });
      codes.push(res.statusCode);
    }
    expect(codes.slice(0, 8).every((c) => c === 401)).toBe(true);
    expect(codes[8]).toBe(429);
  });
});
