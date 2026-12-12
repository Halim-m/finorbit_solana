import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { Pool } from 'pg';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest';
import { POOL } from '../src/shared/db/tokens.js';
import { MAILER } from '../src/shared/kernel/mailer.js';
import type { ConsoleMailer } from '../src/shared/mail/console-mailer.js';
import { buildApp } from './support.js';

const TOKEN = 'i'.repeat(40);
let app: NestFastifyApplication;
let pool: Pool;

beforeAll(async () => {
  app = await buildApp(inject('databaseUrl'), { INTERNAL_ADMIN_TOKEN: TOKEN });
  pool = app.get<Pool>(POOL);
});
afterAll(() => app.close());
beforeEach(async () => {
  await pool.query('truncate core.email_codes, core.refresh_tokens, core.user_identities, core.users, core.wallet_proofs, core.payout_wallets, core.wallet_nonces, core.wallets cascade');
});

const run = (users: unknown[], dryRun: boolean, token: string | null = TOKEN) =>
  app.inject({
    method: 'POST',
    url: '/admin/legacy-users/import',
    payload: { users, dryRun } as object,
    headers: token ? { 'x-internal-admin': token } : {},
  });

const headers = { 'x-forwarded-for': '6.6.6.6, 9.9.9.9' };
async function walletSignIn(account: ReturnType<typeof privateKeyToAccount>) {
  const ch = (await app.inject({ method: 'POST', url: '/auth/siwe/nonce', payload: { address: account.address }, headers })).json();
  const res = await app.inject({ method: 'POST', url: '/auth/siwe', payload: { nonce: ch.nonce, signature: await account.signMessage({ message: ch.message }) }, headers });
  expect(res.statusCode, res.body).toBe(200);
  return res.json() as { accessToken: string; user: { id: number } };
}
async function emailSignIn(email: string) {
  const mailer = app.get<ConsoleMailer>(MAILER, { strict: false });
  await app.inject({ method: 'POST', url: '/auth/email/request', payload: { email }, headers });
  const code = /(\d{6})/.exec(mailer.sent.at(-1)!.text)![1];
  return (await app.inject({ method: 'POST', url: '/auth/email/verify', payload: { email, code }, headers })).json() as { user: { id: number } };
}

describe('legacy user import', () => {
  it('needs an admin', async () => {
    expect((await run([], true, null)).statusCode).toBe(401);
  });

  it('counts on a dry run, adds once, and skips known emails the second time', async () => {
    const people = [
      { email: 'Ali@Example.com', name: 'Ali' },
      { email: 'ali@example.com', name: 'Ali again' },
      { email: 'veli@example.com', name: null },
      { email: 'not-an-email' },
    ];
    const dry = (await run(people, true)).json();
    expect(dry).toMatchObject({ received: 4, invalid: 1, existing: 0, added: 0, wouldAdd: 2 });
    expect((await pool.query('select count(*)::int as n from core.users')).rows[0].n).toBe(0);

    expect((await run(people, false)).json()).toMatchObject({ added: 2, wouldAdd: 2 });
    expect((await pool.query("select external_id, name from core.users order by external_id")).rows).toEqual([
      { external_id: 'ali@example.com', name: 'Ali' },
      { external_id: 'veli@example.com', name: null },
    ]);
    expect((await run(people, false)).json()).toMatchObject({ added: 0, existing: 2, wouldAdd: 0 });
  });

  it('brings the wallets along: the email and every wallet open the same account', async () => {
    const [a, b, shared, theirs] = [0, 1, 2, 3].map(() => privateKeyToAccount(generatePrivateKey()));
    // someone already proved `theirs` in the app: their signature outranks the old system's record
    const other = await walletSignIn(theirs!);
    const people = [
      { email: 'cuzdanli@example.com', name: 'Cüzdanlı', wallets: [a!.address, b!.address.toLowerCase(), shared!.address, theirs!.address, 'nope'] },
      { email: 'baska@example.com', wallets: [shared!.address] },
    ];
    const dry = (await run(people, true)).json();
    expect(dry.wallets).toEqual({ received: 6, invalid: 1, conflicting: 1, linked: 2, already: 0, taken: 1 });
    expect((await pool.query("select count(*)::int as n from core.wallet_proofs where source = 'legacy'")).rows[0].n).toBe(0);

    expect((await run(people, false)).json().wallets).toMatchObject({ linked: 2, taken: 1, conflicting: 1 });
    expect((await run(people, false)).json().wallets).toMatchObject({ linked: 0, already: 2, taken: 1 });
    const id = Number((await pool.query("select id from core.users where external_id = 'cuzdanli@example.com'")).rows[0].id);

    // either wallet signs into that account; the first one is where rewards go
    expect((await walletSignIn(a!)).user.id).toBe(id);
    expect((await walletSignIn(b!)).user.id).toBe(id);
    const wallets = (await app.inject({ method: 'GET', url: '/wallets', headers: { authorization: `Bearer ${(await walletSignIn(a!)).accessToken}` } })).json().wallets;
    expect(wallets.map((w: { address: string; payout: boolean }) => [w.address.toLowerCase(), w.payout]).sort())
      .toEqual([[a!.address.toLowerCase(), true], [b!.address.toLowerCase(), false]].sort());
    // and so does the email
    expect((await emailSignIn('cuzdanli@example.com')).user.id).toBe(id);
    // the contested wallet went to nobody; the one proven in the app stayed where it was
    expect((await walletSignIn(shared!)).user.id).not.toBe(id);
    expect((await walletSignIn(theirs!)).user.id).toBe(other.user.id);
  });

  it('lets an imported person take the account over with an emailed code', async () => {
    await run([{ email: 'eski@example.com', name: 'Eski Kullanıcı' }], false);
    const id = (await pool.query("select id from core.users where external_id = 'eski@example.com'")).rows[0].id;
    const mailer = app.get<ConsoleMailer>(MAILER, { strict: false });
    const headers = { 'x-forwarded-for': '6.6.6.6, 9.9.9.9' };
    await app.inject({ method: 'POST', url: '/auth/email/request', payload: { email: 'eski@example.com' }, headers });
    const code = /(\d{6})/.exec(mailer.sent.at(-1)!.text)![1];
    const res = await app.inject({ method: 'POST', url: '/auth/email/verify', payload: { email: 'eski@example.com', code }, headers });
    expect(res.json().user).toMatchObject({ id: Number(id), name: 'Eski Kullanıcı' });
  });
});
