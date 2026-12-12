import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterEach, describe, expect, inject, it } from 'vitest';
import { loadEnv } from '../src/shared/config/env.js';
import { buildApp } from './support.js';

let app: NestFastifyApplication | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

const SECRET = 'dev-login-secret-of-24-chars+';
const post = (a: NestFastifyApplication, payload: object, ip = '203.0.113.5') =>
  a.inject({ method: 'POST', url: '/auth/dev', payload, headers: { 'x-forwarded-for': ip } });

describe('dev login', () => {
  it('does not exist unless a secret is configured', async () => {
    app = await buildApp(inject('databaseUrl'));
    const res = await post(app, { secret: SECRET, email: 'a@example.com' });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ code: 'not_found' });
  });

  it('signs in as the given email with the right secret, and only then', async () => {
    app = await buildApp(inject('databaseUrl'), { DEV_LOGIN_SECRET: SECRET });
    const bad = await post(app, { secret: `${SECRET.slice(0, -1)}-`, email: 'a@example.com' });
    expect(bad.statusCode).toBe(401);
    expect(bad.json()).toEqual({ code: 'invalid_dev_secret' });

    const ok = await post(app, { secret: SECRET, email: 'Dev.User@Example.com', name: 'Dev' });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().user).toMatchObject({ email: 'dev.user@example.com', providers: ['dev'], name: 'Dev' });
    const me = await app.inject({ method: 'GET', url: '/me', headers: { authorization: `Bearer ${ok.json().accessToken}` } });
    expect(me.statusCode).toBe(200);
  });

  it('demo login is absent unless enabled, then signs in as the fixed demo user', async () => {
    app = await buildApp(inject('databaseUrl'));
    const off = await app.inject({ method: 'POST', url: '/auth/demo', headers: { 'x-forwarded-for': '203.0.113.7' } });
    expect(off.statusCode).toBe(404);
    await app.close();

    app = await buildApp(inject('databaseUrl'), { DEMO_LOGIN: 'true' });
    const a = await app.inject({ method: 'POST', url: '/auth/demo', headers: { 'x-forwarded-for': '203.0.113.7' } });
    const b = await app.inject({ method: 'POST', url: '/auth/demo', headers: { 'x-forwarded-for': '203.0.113.7' } });
    expect(a.statusCode).toBe(200);
    expect(a.json().user).toMatchObject({ email: 'demo@finscope.app', name: 'Demo' });
    expect(b.json().user.id).toBe(a.json().user.id);
  });

  it('keeps production from enabling demo login', () => {
    const base = { DATABASE_URL: 'postgres://x', APP_JWT_SECRET: 'x'.repeat(40), DEMO_LOGIN: 'true' };
    expect(() => loadEnv({ ...base, APP_ENV: 'production' })).toThrow('invalid environment: DEMO_LOGIN');
    expect(() => loadEnv({ ...base, APP_ENV: 'prototype' })).not.toThrow();
  });

  it('keeps production from starting with it', () => {
    const base = { DATABASE_URL: 'postgres://x', APP_JWT_SECRET: 'x'.repeat(40), DEV_LOGIN_SECRET: SECRET };
    expect(() => loadEnv({ ...base, APP_ENV: 'production' })).toThrow('invalid environment: DEV_LOGIN_SECRET');
    expect(() => loadEnv({ ...base, APP_ENV: 'prototype' })).not.toThrow();
  });
});
