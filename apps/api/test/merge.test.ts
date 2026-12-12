import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { Pool } from 'pg';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { POOL } from '../src/shared/db/tokens.js';
import { MAILER } from '../src/shared/kernel/mailer.js';
import type { ConsoleMailer } from '../src/shared/mail/console-mailer.js';
import { createFlow } from './flow.js';
import { buildApp } from './support.js';

let app: NestFastifyApplication;
let pool: Pool;
let mailer: ConsoleMailer;
const flow = createFlow(() => app, 'mg');
let admin: Awaited<ReturnType<typeof flow.newUser>>;

beforeAll(async () => {
  app = await buildApp(inject('databaseUrl'));
  pool = app.get<Pool>(POOL);
  mailer = app.get<ConsoleMailer>(MAILER, { strict: false });
  admin = await flow.newUser('admin@example.com');
});
afterAll(() => app.close());

const code = () => /(\d{6})/.exec(mailer.sent.at(-1)!.text)![1]!;
async function emailAccount(email: string) {
  await flow.api('POST', '/auth/email/request', undefined, { email });
  return (await flow.api('POST', '/auth/email/verify', undefined, { email, code: code() })).json() as { accessToken: string; refreshToken: string; user: { id: number } };
}
async function walletAccount() {
  const account = privateKeyToAccount(generatePrivateKey());
  const ch = (await flow.api('POST', '/auth/siwe/nonce', undefined, { address: account.address })).json();
  const s = (await flow.api('POST', '/auth/siwe', undefined, { nonce: ch.nonce, signature: await account.signMessage({ message: ch.message }) })).json();
  return { ...s, account } as { accessToken: string; refreshToken: string; user: { id: number }; account: typeof account };
}
async function mergeByWallet(token: string, account: ReturnType<typeof privateKeyToAccount>) {
  const ch = (await flow.api('POST', '/wallets/nonce', token, { address: account.address })).json();
  return flow.api('POST', '/me/merge', token, { method: 'wallet', nonce: ch.nonce, signature: await account.signMessage({ message: ch.message }) });
}
const count = async (table: string, userId: number) => (await pool.query(`select count(*)::int as n from core.${table} where user_id = $1`, [userId])).rows[0].n as number;

describe('merging accounts', () => {
  it('brings a wallet-only account into an email account: wallets, rewards, requests move; the old account stops working', async () => {
    const keeper = await emailAccount(`keep${Date.now()}@example.com`);
    const other = await walletAccount();
    await flow.api('POST', '/support', other.accessToken, { kind: 'suggestion', message: 'A suggestion from my wallet account.' });
    await pool.query('update core.users set onboarded_at = now() where id = $1', [other.user.id]);

    const merged = await mergeByWallet(keeper.accessToken, other.account);
    expect(merged.statusCode, merged.body).toBe(200);
    expect(merged.json().onboarded).toBe(true);

    const wallets = (await flow.api('GET', '/wallets', keeper.accessToken)).json().wallets;
    expect(wallets.map((w: { address: string }) => w.address.toLowerCase())).toEqual([other.account.address.toLowerCase()]);
    expect(wallets[0].payout).toBe(true);
    expect((await flow.api('GET', '/support', keeper.accessToken)).json().requests).toHaveLength(1);
    expect(await count('wallet_proofs', other.user.id)).toBe(0);

    // the old account is gone: its session and refresh token no longer work, and the wallet signs into the keeper
    expect((await flow.api('GET', '/me', other.accessToken)).statusCode).toBe(401);
    expect((await flow.api('POST', '/auth/refresh', undefined, { refreshToken: other.refreshToken })).statusCode).toBe(401);
    const again = await walletAccountSignIn(other.account);
    expect(again.user.id).toBe(keeper.user.id);
  });

  it('brings an email account in with its code, and refuses a wallet signature for an account that has an email', async () => {
    const keeper = await walletAccount();
    const email = `old${Date.now()}@example.com`;
    const other = await emailAccount(email);
    // the other account also has a wallet: its signature is not enough, because the account is protected by an email
    const wallet = privateKeyToAccount(generatePrivateKey());
    const ch = (await flow.api('POST', '/wallets/nonce', other.accessToken, { address: wallet.address })).json();
    await flow.api('POST', '/wallets/verify', other.accessToken, { nonce: ch.nonce, signature: await wallet.signMessage({ message: ch.message }) });
    expect((await mergeByWallet(keeper.accessToken, wallet)).json()).toEqual({ code: 'merge_needs_email' });

    await flow.api('POST', '/me/email/request', keeper.accessToken, { email });
    expect((await flow.api('POST', '/me/merge', keeper.accessToken, { method: 'email', email, code: '000000' })).json()).toEqual({ code: 'invalid_code' });
    await flow.api('POST', '/me/email/request', keeper.accessToken, { email });
    const merged = await flow.api('POST', '/me/merge', keeper.accessToken, { method: 'email', email, code: code() });
    expect(merged.statusCode, merged.body).toBe(200);
    expect(merged.json().email).toBe(email);
    expect(merged.json().providers.sort()).toEqual(['email', 'wallet']);
    expect((await flow.api('GET', '/wallets', keeper.accessToken)).json().wallets).toHaveLength(2);
    // signing in with that email now opens the keeper (a fourth code in fifteen minutes would be refused, so age them)
    await pool.query("update core.email_codes set created_at = created_at - interval '16 minutes' where email = $1", [email]);
    expect((await emailAccount(email)).user.id).toBe(keeper.user.id);
  });

  it('refuses when both accounts played the same campaign, and changes nothing', async () => {
    const keeper = await flow.participant();
    const other = await flow.participant();
    await pool.query('update core.users set onboarded_at = now() where id = any($1)', [[keeper.user.id, other.user.id]]);
    const { id } = await flow.createAndPublish(admin.accessToken, { eligible: [keeper, other].map((p) => ({ address: p.account.address, tierPosition: 0 })) });
    for (const p of [keeper, other]) await flow.api('POST', `/campaigns/${id}/join`, p.token);
    await flow.api('POST', '/support', other.token, { kind: 'complaint', message: 'This should not move when merge fails.' });
    // the other account is a Google one here; its email code is the proof
    const email = (await pool.query(`select email from core.user_identities where user_id = $1`, [other.user.id])).rows[0].email as string;
    await flow.api('POST', '/me/email/request', keeper.token, { email });
    const refused = await flow.api('POST', '/me/merge', keeper.token, { method: 'email', email, code: code() });
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toEqual({ code: 'merge_overlap' });
    expect(await count('support_requests', other.user.id)).toBe(1);
    expect(await count('wallet_proofs', other.user.id)).toBe(1);
    expect((await flow.api('GET', '/me', other.token)).statusCode).toBe(200);
  });

  it('carries a place on a published campaign\'s frozen list over to the keeper', async () => {
    const keeper = await emailAccount(`place${Date.now()}@example.com`);
    const other = await walletAccount();
    const { id, published } = await flow.createAndPublish(admin.accessToken, { eligible: [{ address: other.account.address, tierPosition: 0 }] });
    expect(published.json().eligibleAccounts).toBe(1);
    await pool.query('update core.users set onboarded_at = now() where id = $1', [keeper.user.id]);
    expect((await flow.api('GET', `/campaigns/${id}`, keeper.accessToken)).json().eligibility.eligible).toBe(false);

    expect((await mergeByWallet(keeper.accessToken, other.account)).statusCode).toBe(200);
    expect((await flow.api('GET', `/campaigns/${id}`, keeper.accessToken)).json().eligibility.eligible).toBe(true);
    expect((await flow.api('POST', `/campaigns/${id}/join`, keeper.accessToken)).statusCode).toBe(200);
  });

  it('refuses merging an account into itself or an unknown one', async () => {
    const a = await walletAccount();
    expect((await mergeByWallet(a.accessToken, a.account)).json()).toEqual({ code: 'merge_self' });
    const stranger = privateKeyToAccount(generatePrivateKey());
    expect((await mergeByWallet(a.accessToken, stranger)).json()).toEqual({ code: 'merge_not_found' });
  });
});

async function walletAccountSignIn(account: ReturnType<typeof privateKeyToAccount>) {
  const ch = (await flow.api('POST', '/auth/siwe/nonce', undefined, { address: account.address })).json();
  return (await flow.api('POST', '/auth/siwe', undefined, { nonce: ch.nonce, signature: await account.signMessage({ message: ch.message }) })).json() as { user: { id: number } };
}
