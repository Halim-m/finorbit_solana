import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest';
import { POOL } from '../src/shared/db/tokens.js';
import { MAILER } from '../src/shared/kernel/mailer.js';
import type { ConsoleMailer } from '../src/shared/mail/console-mailer.js';
import { buildApp } from './support.js';

let app: NestFastifyApplication;
let pool: Pool;
let mailer: ConsoleMailer;

beforeAll(async () => {
  app = await buildApp(inject('databaseUrl'), { CORS_ORIGINS: 'https://app.example.com' });
  pool = app.get<Pool>(POOL);
  mailer = app.get<ConsoleMailer>(MAILER, { strict: false });
});
afterAll(() => app.close());
beforeEach(async () => {
  mailer.sent.length = 0;
  await pool.query('truncate core.email_codes, core.refresh_tokens, core.user_identities, core.users cascade');
});

let nextClient = 0;
const client = () => `7.7.${Math.floor(++nextClient / 250)}.${nextClient % 250}`;
const post = (url: string, payload: unknown) =>
  app.inject({ method: 'POST', url, payload: payload as object, headers: { 'x-forwarded-for': `6.6.6.6, ${client()}` } });
const lastCode = () => /(\d{6})/.exec(mailer.sent.at(-1)!.text)![1]!;

describe('email sign-in code', () => {
  it('signs a new person up with the emailed code, and the same person in again', async () => {
    const asked = await post('/auth/email/request', { email: 'New.Person@Example.com' });
    expect(asked.statusCode).toBe(200);
    expect(asked.json()).toEqual({ sent: true });
    expect(mailer.sent[0]!.to).toBe('new.person@example.com');

    const first = await post('/auth/email/verify', { email: 'new.person@example.com', code: lastCode() });
    expect(first.statusCode).toBe(200);
    expect(first.json().user).toMatchObject({ email: 'new.person@example.com', providers: ['email'], onboarded: false });

    await post('/auth/email/request', { email: 'new.person@example.com' });
    const again = await post('/auth/email/verify', { email: 'NEW.PERSON@example.com', code: lastCode() });
    expect(again.json().user.id).toBe(first.json().user.id);
  });

  it('takes over a legacy account with the same email, keeping its history', async () => {
    const { rows } = await pool.query("insert into core.users (external_id, name, onboarded_at) values ('Eski@Example.com', 'Eski', now()) returning id");
    await post('/auth/email/request', { email: 'eski@example.com' });
    const session = await post('/auth/email/verify', { email: 'eski@example.com', code: lastCode() });
    expect(session.json().user).toMatchObject({ id: Number(rows[0].id), name: 'Eski', onboarded: true });
    await post('/auth/email/request', { email: 'baska@example.com' });
    const other = await post('/auth/email/verify', { email: 'baska@example.com', code: lastCode() });
    expect(other.json().user.id).not.toBe(Number(rows[0].id));
  });

  it('refuses a wrong code, and a code that was already used', async () => {
    await post('/auth/email/request', { email: 'a@example.com' });
    const code = lastCode();
    const wrong = code === '000000' ? '111111' : '000000';
    const bad = await post('/auth/email/verify', { email: 'a@example.com', code: wrong });
    expect(bad.statusCode).toBe(422);
    expect(bad.json()).toEqual({ code: 'invalid_code' });
    expect((await post('/auth/email/verify', { email: 'a@example.com', code })).statusCode).toBe(200);
    expect((await post('/auth/email/verify', { email: 'a@example.com', code })).statusCode).toBe(422);
  });

  it('kills a code after five wrong guesses and says when to come back, even if the sixth is right', async () => {
    await post('/auth/email/request', { email: 'b@example.com' });
    const code = lastCode();
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 4; i++) expect((await post('/auth/email/verify', { email: 'b@example.com', code: wrong })).json()).toEqual({ code: 'invalid_code' });
    const fifth = await post('/auth/email/verify', { email: 'b@example.com', code: wrong });
    expect(fifth.statusCode).toBe(429);
    expect(fifth.json().code).toBe('too_many_attempts');
    expect(Number(fifth.headers['retry-after'])).toBeGreaterThanOrEqual(1);
    const sixth = await post('/auth/email/verify', { email: 'b@example.com', code });
    expect(sixth.statusCode).toBe(429);
    expect(sixth.headers['retry-after']).toBeDefined();
    // a fresh code works again
    await post('/auth/email/request', { email: 'b@example.com' });
    expect((await post('/auth/email/verify', { email: 'b@example.com', code: lastCode() })).statusCode).toBe(200);
  });

  it('shuts an address for the day after fifteen wrong guesses over all its codes', async () => {
    const wrongFor = (code: string) => (code === '000000' ? '111111' : '000000');
    for (let round = 0; round < 3; round++) {
      await pool.query("update core.email_codes set created_at = created_at - interval '16 minutes' where email = 'e@example.com'");
      expect((await post('/auth/email/request', { email: 'e@example.com' })).statusCode).toBe(200);
      const code = lastCode();
      for (let i = 0; i < 5; i++) await post('/auth/email/verify', { email: 'e@example.com', code: wrongFor(code) });
    }
    await pool.query("update core.email_codes set created_at = created_at - interval '16 minutes' where email = 'e@example.com'");
    const asked = await post('/auth/email/request', { email: 'e@example.com' });
    expect(asked.statusCode).toBe(429);
    expect(asked.json().code).toBe('too_many_attempts');
    expect(Number(asked.headers['retry-after'])).toBeGreaterThan(20 * 3600);
  });

  it('refuses an expired code', async () => {
    await post('/auth/email/request', { email: 'c@example.com' });
    await pool.query("update core.email_codes set expires_at = now() - interval '1 minute'");
    expect((await post('/auth/email/verify', { email: 'c@example.com', code: lastCode() })).statusCode).toBe(422);
  });

  it('mails one address at most three codes in fifteen minutes', async () => {
    for (let i = 0; i < 3; i++) expect((await post('/auth/email/request', { email: 'd@example.com' })).statusCode).toBe(200);
    const fourth = await post('/auth/email/request', { email: 'd@example.com' });
    expect(fourth.statusCode).toBe(429);
    expect(fourth.json().code).toBe('too_many_codes');
    expect(Number(fourth.headers['retry-after'])).toBeGreaterThan(0);
    expect(mailer.sent).toHaveLength(3);
  });

  it('mails at most ten codes an hour from one network address, to anyone', async () => {
    const from = { 'x-forwarded-for': '6.6.6.6, 8.8.8.8' };
    for (let i = 0; i < 10; i++) {
      expect((await app.inject({ method: 'POST', url: '/auth/email/request', payload: { email: `ip${i}@example.com` }, headers: from })).statusCode).toBe(200);
    }
    const eleventh = await app.inject({ method: 'POST', url: '/auth/email/request', payload: { email: 'ip10@example.com' }, headers: from });
    expect(eleventh.statusCode).toBe(429);
    expect(eleventh.headers['retry-after']).toBe('3600');
  });

  it('rejects malformed input', async () => {
    expect((await post('/auth/email/request', { email: 'not-an-email' })).statusCode).toBe(422);
    expect((await post('/auth/email/verify', { email: 'a@example.com', code: '12ab56' })).statusCode).toBe(422);
  });
});

describe('browser access', () => {
  it('answers the web app origin and no other', async () => {
    const allowed = await app.inject({
      method: 'OPTIONS',
      url: '/auth/email/request',
      headers: { origin: 'https://app.example.com', 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type' },
    });
    expect(allowed.headers['access-control-allow-origin']).toBe('https://app.example.com');
    const other = await app.inject({
      method: 'OPTIONS',
      url: '/auth/email/request',
      headers: { origin: 'https://evil.example', 'access-control-request-method': 'POST' },
    });
    expect(other.headers['access-control-allow-origin']).toBeUndefined();
  });
});
