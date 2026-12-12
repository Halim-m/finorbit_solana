import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { POOL } from '../src/shared/db/tokens.js';
import { MAILER } from '../src/shared/kernel/mailer.js';
import type { ConsoleMailer } from '../src/shared/mail/console-mailer.js';
import { buildApp } from './support.js';

const APP = 'https://app.example.com';
let app: NestFastifyApplication;
let pool: Pool;
let mailer: ConsoleMailer;
beforeAll(async () => {
  app = await buildApp(inject('databaseUrl'), { CORS_ORIGINS: APP });
  pool = app.get<Pool>(POOL);
  mailer = app.get<ConsoleMailer>(MAILER, { strict: false });
});
afterAll(() => app.close());

let n = 0;
const web = { origin: APP, 'x-session-transport': 'cookie' };
const post = (url: string, payload: object, headers: Record<string, string> = {}) =>
  app.inject({ method: 'POST', url, payload, headers: { 'x-forwarded-for': `6.6.6.6, 4.4.${Math.floor(++n / 250)}.${n % 250}`, ...headers } });
const cookieOf = (res: { headers: Record<string, unknown> }) => String(res.headers['set-cookie'] ?? '');
const tokenIn = (setCookie: string) => /fs_refresh=([^;]*)/.exec(setCookie)?.[1] ?? '';

async function signIn(email: string, headers: Record<string, string>) {
  await post('/auth/email/request', { email }, headers);
  const code = /(\d{6})/.exec(mailer.sent.at(-1)!.text)![1]!;
  return post('/auth/email/verify', { email, code }, headers);
}

describe('refresh token transport', () => {
  it('gives the web app an HttpOnly cookie instead of a token in the body', async () => {
    const res = await signIn('cookie@example.com', web);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().refreshToken).toBeUndefined();
    expect(res.json().accessToken).toBeTruthy();
    const set = cookieOf(res);
    for (const flag of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/auth', 'Max-Age=2592000']) expect(set).toContain(flag);
    expect(tokenIn(set).length).toBeGreaterThan(20);
  });

  it('keeps the token in the body for the mobile app, exactly as before', async () => {
    const res = await signIn('mobile@example.com', {});
    expect(typeof res.json().refreshToken).toBe('string');
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('refreshes from the cookie, rotates it, and a stolen old cookie revokes the whole family', async () => {
    const first = tokenIn(cookieOf(await signIn('rotate@example.com', web)));
    const renewed = await post('/auth/refresh', {}, { ...web, cookie: `fs_refresh=${first}` });
    expect(renewed.statusCode, renewed.body).toBe(200);
    expect(renewed.json().refreshToken).toBeUndefined();
    const second = tokenIn(cookieOf(renewed));
    expect(second).not.toBe(first);

    await pool.query("update core.refresh_tokens set rotated_at = rotated_at - interval '1 minute' where rotated_at is not null");
    const replay = await post('/auth/refresh', {}, { ...web, cookie: `fs_refresh=${first}` });
    expect(replay.statusCode).toBe(401);
    expect(cookieOf(replay)).toContain('Max-Age=0');
    expect((await post('/auth/refresh', {}, { ...web, cookie: `fs_refresh=${second}` })).statusCode).toBe(401);
  });

  it('refuses cookie mode from an origin that is not ours, before anything happens', async () => {
    await post('/auth/email/request', { email: 'evil@example.com' });
    const code = /(\d{6})/.exec(mailer.sent.at(-1)!.text)![1]!;
    const res = await post('/auth/email/verify', { email: 'evil@example.com', code }, { 'x-session-transport': 'cookie', origin: 'https://evil.example' });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({ code: 'origin_not_allowed' });
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('lets the admin console, served by the API itself, use the cookie too', async () => {
    const own = { origin: 'https://api.finorbit.app', 'x-session-transport': 'cookie' };
    const res = await signIn('console@example.com', own);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().refreshToken).toBeUndefined();
    expect(tokenIn(cookieOf(res)).length).toBeGreaterThan(20);
  });

  it('signs out from the cookie: the family is revoked and the cookie cleared', async () => {
    const token = tokenIn(cookieOf(await signIn('bye@example.com', web)));
    const out = await post('/auth/logout', {}, { ...web, cookie: `fs_refresh=${token}` });
    expect(out.statusCode).toBe(204);
    expect(cookieOf(out)).toContain('Max-Age=0');
    expect((await post('/auth/refresh', {}, { ...web, cookie: `fs_refresh=${token}` })).statusCode).toBe(401);
  });

  it('allows credentials only for our own origin, never a reflected stranger', async () => {
    const ok = await app.inject({ method: 'OPTIONS', url: '/auth/refresh', headers: { origin: APP, 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type,x-session-transport' } });
    expect(ok.headers['access-control-allow-origin']).toBe(APP);
    expect(ok.headers['access-control-allow-credentials']).toBe('true');
    expect(ok.headers['access-control-max-age']).toBe('600');
    const evil = await app.inject({ method: 'OPTIONS', url: '/auth/refresh', headers: { origin: 'https://evil.example', 'access-control-request-method': 'POST' } });
    expect(evil.headers['access-control-allow-origin']).toBeUndefined();
    const simple = await app.inject({ method: 'GET', url: '/healthz', headers: { origin: APP } });
    expect(String(simple.headers['vary'])).toContain('Origin');
  });
});
