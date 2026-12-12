import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { Pool } from 'pg';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest';
import { POOL } from '../src/shared/db/tokens.js';
import { buildApp } from './support.js';

let app: NestFastifyApplication;
let pool: Pool;

beforeAll(async () => {
  app = await buildApp(inject('databaseUrl'));
  pool = app.get<Pool>(POOL);
});
afterAll(() => app.close());
beforeEach(async () => {
  await pool.query(
    'truncate core.refresh_tokens, core.user_identities, core.payout_wallets, core.wallet_proofs, core.wallet_nonces, core.wallets, core.users cascade',
  );
});

let nextClient = 0;
const client = () => `8.8.${Math.floor(++nextClient / 250)}.${nextClient % 250}`;
const post = (url: string, payload: unknown, token?: string) =>
  app.inject({
    method: 'POST',
    url,
    payload: payload as object,
    headers: { 'x-forwarded-for': `6.6.6.6, ${client()}`, ...(token ? { authorization: `Bearer ${token}` } : {}) },
  });

async function walletSignIn(account = privateKeyToAccount(generatePrivateKey())) {
  const challenge = (await post('/auth/siwe/nonce', { address: account.address })).json();
  const res = await post('/auth/siwe', { nonce: challenge.nonce, signature: await account.signMessage({ message: challenge.message }) });
  return { account, res };
}

describe('wallet sign-in', () => {
  it('creates an account and proves the wallet on the first sign-in, and signs the same account in again', async () => {
    const { account, res } = await walletSignIn();
    expect(res.statusCode).toBe(200);
    expect(res.json().user).toMatchObject({ email: null, providers: ['wallet'], onboarded: false });

    const wallets = await app.inject({ method: 'GET', url: '/wallets', headers: { authorization: `Bearer ${res.json().accessToken}` } });
    expect(JSON.stringify(wallets.json()).toLowerCase()).toContain(account.address.toLowerCase());

    const again = await walletSignIn(account);
    expect(again.res.json().user.id).toBe(res.json().user.id);
  });

  it('signs in whoever proved the wallet first, even if that account came from elsewhere', async () => {
    const account = privateKeyToAccount(generatePrivateKey());
    await pool.query("insert into core.users (external_id) values ('first@example.com')");
    const { rows } = await pool.query("select id from core.users where external_id = 'first@example.com'");
    const challenge = (await post('/auth/siwe/nonce', { address: account.address })).json();
    const signature = await account.signMessage({ message: challenge.message });
    const wallet = (await pool.query("insert into core.wallets (address) values ($1) returning id", [account.address.toLowerCase()])).rows[0];
    await pool.query('insert into core.wallet_proofs (wallet_id, user_id, message, signature) values ($1, $2, $3, $4)', [wallet.id, rows[0].id, challenge.message, signature]);
    const { res } = await walletSignIn(account);
    expect(res.statusCode).toBe(200);
    expect(res.json().user.id).toBe(Number(rows[0].id));
  });

  it('refuses a signature from another key and spends the nonce', async () => {
    const account = privateKeyToAccount(generatePrivateKey());
    const challenge = (await post('/auth/siwe/nonce', { address: account.address })).json();
    const stranger = privateKeyToAccount(generatePrivateKey());
    const bad = await post('/auth/siwe', { nonce: challenge.nonce, signature: await stranger.signMessage({ message: challenge.message }) });
    expect(bad.statusCode).toBe(422);
    expect(bad.json()).toEqual({ code: 'signature_mismatch' });
    const retry = await post('/auth/siwe', { nonce: challenge.nonce, signature: await account.signMessage({ message: challenge.message }) });
    expect(retry.json()).toEqual({ code: 'nonce_invalid' });
  });

  it('does not let a nonce asked for by a signed-in user be used to sign in', async () => {
    const owner = await walletSignIn();
    const account = privateKeyToAccount(generatePrivateKey());
    const challenge = (await post('/wallets/nonce', { address: account.address }, owner.res.json().accessToken)).json();
    const res = await post('/auth/siwe', { nonce: challenge.nonce, signature: await account.signMessage({ message: challenge.message }) });
    expect(res.statusCode).toBe(422);
    expect(res.json()).toEqual({ code: 'nonce_invalid' });
  });
});
