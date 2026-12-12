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
