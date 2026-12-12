import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { Pool } from 'pg';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest';
import { POOL } from '../src/shared/db/tokens.js';
import { MAILER } from '../src/shared/kernel/mailer.js';
import type { ConsoleMailer } from '../src/shared/mail/console-mailer.js';
import { buildApp } from './support.js';
import { defaultNickname } from '../src/modules/identity/domain/nickname.js';

let app: NestFastifyApplication;
let pool: Pool;
let mailer: ConsoleMailer;

beforeAll(async () => {
  app = await buildApp(inject('databaseUrl'));
  pool = app.get<Pool>(POOL);
  mailer = app.get<ConsoleMailer>(MAILER, { strict: false });
});
afterAll(() => app.close());
beforeEach(async () => {
  mailer.sent.length = 0;
  await pool.query('truncate core.email_codes, core.refresh_tokens, core.user_identities, core.payout_wallets, core.wallet_proofs, core.wallet_nonces, core.wallets, core.users cascade');
});

let nextClient = 0;
const client = () => `9.9.${Math.floor(++nextClient / 250)}.${nextClient % 250}`;
const call = (method: 'GET' | 'POST' | 'PATCH', url: string, payload?: unknown, token?: string) =>
  app.inject({
    method,
    url,
    ...(payload === undefined ? {} : { payload: payload as object }),
    headers: { 'x-forwarded-for': `6.6.6.6, ${client()}`, ...(token ? { authorization: `Bearer ${token}` } : {}) },
  });
const lastCode = () => /(\d{6})/.exec(mailer.sent.at(-1)!.text)![1]!;

async function emailSession(email: string) {
  await call('POST', '/auth/email/request', { email });
  const res = await call('POST', '/auth/email/verify', { email, code: lastCode() });
  return res.json() as { accessToken: string; refreshToken: string; user: { id: number } };
}
async function walletSession() {
  const account = privateKeyToAccount(generatePrivateKey());
  const ch = (await call('POST', '/auth/siwe/nonce', { address: account.address })).json();
  const res = await call('POST', '/auth/siwe', { nonce: ch.nonce, signature: await account.signMessage({ message: ch.message }) });
  return res.json() as { accessToken: string; refreshToken: string; user: { id: number } };
}

describe('nickname', () => {
  it('is validated, unique ignoring case, and shown on the leaderboard instead of the address', async () => {
    const a = await emailSession('a@example.com');
    const b = await emailSession('b@example.com');
    expect((await call('PATCH', '/me', { nickname: 'Kripto Kedi' }, a.accessToken)).json().nickname).toBe('Kripto Kedi');
    const taken = await call('PATCH', '/me', { nickname: 'kripto kedi' }, b.accessToken);
    expect(taken.statusCode).toBe(409);
    expect(taken.json()).toEqual({ code: 'nickname_taken' });
    expect((await call('PATCH', '/me', { nickname: '0x7be1aa30cd' }, b.accessToken)).json()).toEqual({ code: 'invalid_nickname' });
    expect((await call('PATCH', '/me', { nickname: 'a' }, b.accessToken)).statusCode).toBe(422);
    // clearing it brings back the account's default name, which nobody else may take
    expect((await call('PATCH', '/me', { nickname: null }, a.accessToken)).json().nickname).toBe(defaultNickname(a.user.id));
    expect((await call('PATCH', '/me', { nickname: defaultNickname(a.user.id) }, b.accessToken)).json()).toEqual({ code: 'invalid_nickname' });

  });
});

describe('adding an email to a wallet account', () => {
  it('adds a proven email, refuses one another account holds, and keeps the same account', async () => {
    const wallet = await walletSession();
    await call('POST', '/me/email/request', { email: 'sahip@example.com' }, wallet.accessToken);
    const linked = await call('POST', '/me/email/verify', { email: 'sahip@example.com', code: lastCode() }, wallet.accessToken);
    expect(linked.statusCode).toBe(200);
    expect(linked.json()).toMatchObject({ id: wallet.user.id, email: 'sahip@example.com' });
    expect(linked.json().providers).toEqual(['email', 'wallet']);

    // signing in by that email now lands on the same account
    const again = await emailSession('sahip@example.com');
    expect(again.user.id).toBe(wallet.user.id);

    const other = await walletSession();
    await call('POST', '/me/email/request', { email: 'sahip@example.com' }, other.accessToken);
    const refused = await call('POST', '/me/email/verify', { email: 'sahip@example.com', code: lastCode() }, other.accessToken);
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toEqual({ code: 'email_taken' });
  });

  it('refuses a wrong code', async () => {
    const wallet = await walletSession();
    await call('POST', '/me/email/request', { email: 'x@example.com' }, wallet.accessToken);
    const wrong = lastCode() === '000000' ? '111111' : '000000';
    expect((await call('POST', '/me/email/verify', { email: 'x@example.com', code: wrong }, wallet.accessToken)).statusCode).toBe(422);
  });
});

describe('sign out everywhere', () => {
  it('stops every refresh token of the person', async () => {
    const first = await emailSession('c@example.com');
    const second = await emailSession('c@example.com'); // another device
    expect((await call('POST', '/auth/logout-all', undefined, first.accessToken)).statusCode).toBe(204);
    for (const s of [first, second]) {
      const r = await call('POST', '/auth/refresh', { refreshToken: s.refreshToken });
      expect(r.statusCode).toBe(401);
    }
  });
});

describe('test account purge', () => {
  it('deletes only the smoke test accounts, after a count-only dry run', async () => {
    const admin = await emailSession('admin@example.com');
    const smoke = await emailSession('smoke-123-0@example.com');
    const smoke2 = await emailSession('smoke-123-1@example.com');
    const real = await emailSession('someone@example.com');
    const purge = (dryRun: boolean, token = admin.accessToken) => call('POST', '/admin/test-accounts/purge', { dryRun }, token);

    expect((await purge(false, real.accessToken)).statusCode).toBe(403);
    expect((await purge(true)).json()).toEqual({ found: 2, deleted: 0 });
    expect((await call('GET', '/me', undefined, smoke.accessToken)).statusCode).toBe(200);
    expect((await purge(false)).json()).toEqual({ found: 2, deleted: 2 });
    const status = await pool.query('select id, status from core.users where id = any($1) order by id', [[smoke.user.id, smoke2.user.id, real.user.id]]);
    expect(status.rows.map((r) => r.status)).toEqual(['deleted', 'deleted', 'active']);
    expect((await purge(true)).json()).toEqual({ found: 0, deleted: 0 });
  });
});
