import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { SessionResponse } from '@finscope/contracts';
import { Pool } from 'pg';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest';
import { POOL } from '../src/shared/db/tokens.js';
import { buildApp, idToken } from './support.js';

let app: NestFastifyApplication;
let pool: Pool;

beforeAll(async () => {
  app = await buildApp(inject('databaseUrl'));
  pool = app.get<Pool>(POOL);
});
afterAll(() => app.close());
// ids keep counting up between tests, so per-account rate limits never carry over
beforeEach(async () => {
  await pool.query(
    'truncate core.refresh_tokens, core.user_identities, core.payout_wallets, core.wallet_proofs, core.wallet_nonces, core.wallets, core.users cascade',
  );
});

// every call looks like a new client (the proxy's last X-Forwarded-For entry), so one test's attempts never use up another's limit
let nextClient = 0;
const client = () => `6.6.6.6, 10.1.${Math.floor(++nextClient / 250)}.${nextClient % 250}`;
const post = (url: string, payload: unknown, token?: string, forwardedFor = client()) =>
  app.inject({
    method: 'POST',
    url,
    payload: payload as object,
    headers: { 'x-forwarded-for': forwardedFor, ...(token ? { authorization: `Bearer ${token}` } : {}) },
  });
const call = (method: 'GET' | 'PATCH' | 'DELETE' | 'PUT', url: string, token: string, payload?: unknown) =>
  app.inject({ method, url, headers: { authorization: `Bearer ${token}` }, ...(payload ? { payload: payload as object } : {}) });

async function google(options: Parameters<typeof idToken>[0] = {}) {
  const res = await post('/auth/google', { idToken: await idToken(options) });
  expect(res.statusCode).toBe(200);
  return SessionResponse.parse(res.json());
}

async function linkWallet(accessToken: string, account = privateKeyToAccount(generatePrivateKey())) {
  const challenge = (await post('/wallets/nonce', { address: account.address }, accessToken)).json();
  const signature = await account.signMessage({ message: challenge.message });
  const res = await post('/wallets/verify', { nonce: challenge.nonce, signature }, accessToken);
  return { account, res };
}

describe('ID tokens', () => {
  it('sign in once: the same Google token presented again (copied from a log, say) is refused', async () => {
    const token = await idToken({ sub: 'g-replay', email: 'replay@example.com' });
    expect((await post('/auth/google', { idToken: token })).statusCode).toBe(200);
    // a double tap (seconds apart) is still the same sign-in; later it can only be a copy
    expect((await post('/auth/google', { idToken: token })).statusCode).toBe(200);
    await pool.query("update core.used_id_tokens set used_at = used_at - interval '1 minute'");
    const again = await post('/auth/google', { idToken: token });
    expect(again.statusCode).toBe(401);
    expect(again.json()).toEqual({ code: 'id_token_reused' });
  });
});

describe('admin area', () => {
  it('opens only for a verified allowlisted address: an unverified one on a Google account is not enough', async () => {
    const pretender = await google({ sub: 'g-admin-unverified', email: 'admin@example.com', verified: false });
    expect((await call('GET', '/admin/campaigns', pretender.accessToken)).statusCode).toBe(403);
    const real = await google({ sub: 'g-admin-verified', email: 'admin@example.com', verified: true });
    expect((await call('GET', '/admin/campaigns', real.accessToken)).statusCode).toBe(200);
  });
});

describe('sign-in', () => {
  it('creates one account per identity and recognises the person again', async () => {
    const first = await google();
    const again = await google();
    expect(again.user.id).toBe(first.user.id);
    expect(first.user).toMatchObject({ email: 'ayse@example.com', providers: ['google'], onboarded: false, locale: 'tr' });
    expect((await call('GET', '/me', first.accessToken)).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/me' })).statusCode).toBe(401);
    expect((await call('GET', '/me', 'nope')).json()).toEqual({ code: 'invalid_token' });
  });

  it('refuses tokens for another audience, expired ones and unsigned-by-Google ones', async () => {
    for (const options of [{ aud: 'someone-elses-app' }, { expiresIn: '-1h' }]) {
      const res = await post('/auth/google', { idToken: await idToken(options) });
      expect(res.statusCode).toBe(401);
      expect(res.json()).toEqual({ code: 'invalid_identity_token' });
    }
    expect((await post('/auth/google', { idToken: 'x'.repeat(40) })).statusCode).toBe(401);
  });

  it('requires the request nonce for Apple and keeps the name Apple sends once', async () => {
    const token = await idToken({ provider: 'apple', sub: 'a-1', nonce: 'raw-nonce-123' });
    expect((await post('/auth/apple', { idToken: token, nonce: 'other-nonce-9' })).statusCode).toBe(401);
    const ok = await post('/auth/apple', { idToken: token, nonce: 'raw-nonce-123', name: 'Ayşe' });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().user.name).toBe('Ayşe');
  });

  it('gives a legacy user their history when the verified email matches', async () => {
    const { rows } = await pool.query("insert into core.users (external_id, name) values ('Ayse@Example.com', 'eski') returning id");
    const legacyId = Number(rows[0].id);
    const session = await google();
    expect(session.user.id).toBe(legacyId);
    const apple = await post('/auth/apple', {
      idToken: await idToken({ provider: 'apple', sub: 'a-1', email: 'AYSE@example.com', nonce: 'n0nce-xyz' }),
      nonce: 'n0nce-xyz',
    });
    expect(apple.json().user).toMatchObject({ id: legacyId, providers: ['apple', 'google'] });
    // an unverified email never matches anyone
    const stranger = await google({ sub: 'g-2', verified: false });
    expect(stranger.user.id).not.toBe(legacyId);
  });

  it('survives the same person signing in twice at once', async () => {
    const token = await idToken({ sub: 'g-race' });
    const results = await Promise.all([1, 2, 3, 4].map(() => post('/auth/google', { idToken: token })));
    expect(results.map((r) => r.statusCode)).toEqual([200, 200, 200, 200]);
    expect(new Set(results.map((r) => r.json().user.id)).size).toBe(1);
  });

  it('turns banned accounts away', async () => {
    const session = await google();
    await pool.query("update core.users set status = 'banned'");
    expect((await call('GET', '/me', session.accessToken)).statusCode).toBe(403);
    expect((await post('/auth/google', { idToken: await idToken() })).statusCode).toBe(403);
  });

  it('limits sign-in attempts per address', async () => {
    const codes: number[] = [];
    for (let i = 0; i < 21; i++) codes.push((await post('/auth/google', { idToken: 'x'.repeat(40) }, undefined, '203.0.113.99')).statusCode);
    expect(codes.slice(0, 20).every((c) => c === 401)).toBe(true);
    expect(codes[20]).toBe(429);
  });
});

describe('sessions', () => {
  it('rotates refresh tokens and logs out', async () => {
    const session = await google();
    const next = await post('/auth/refresh', { refreshToken: session.refreshToken });
    expect(next.statusCode).toBe(200);
    expect(next.json().refreshToken).not.toBe(session.refreshToken);
    expect((await call('GET', '/me', next.json().accessToken)).statusCode).toBe(200);
    expect((await post('/auth/logout', { refreshToken: next.json().refreshToken })).statusCode).toBe(204);
    expect((await post('/auth/refresh', { refreshToken: next.json().refreshToken })).statusCode).toBe(401);
  });

  it('revokes the family when a rotated token is replayed after the grace window', async () => {
    const session = await google();
    const next = (await post('/auth/refresh', { refreshToken: session.refreshToken })).json();
    await pool.query("update core.refresh_tokens set rotated_at = now() - interval '1 minute' where rotated_at is not null");
    expect((await post('/auth/refresh', { refreshToken: session.refreshToken })).statusCode).toBe(401);
    expect((await post('/auth/refresh', { refreshToken: next.refreshToken })).statusCode).toBe(401);
  });

  it('updates the locale', async () => {
    const session = await google();
    const res = await call('PATCH', '/me', session.accessToken, { locale: 'en' });
    expect(res.json().locale).toBe('en');
  });
});

describe('wallets', () => {
  it('links a wallet by signature and makes it the payout wallet', async () => {
    const session = await google();
    const { account, res } = await linkWallet(session.accessToken);
    expect(res.statusCode).toBe(200);
    expect(res.json().wallets).toEqual([expect.objectContaining({ address: account.address, payout: true })]);
    // proving the same wallet again is a no-op, not a conflict
    expect((await linkWallet(session.accessToken, account)).res.statusCode).toBe(200);
  });

  it('writes the message itself and refuses a signature from another key', async () => {
    const session = await google();
    const account = privateKeyToAccount(generatePrivateKey());
    const other = privateKeyToAccount(generatePrivateKey());
    const challenge = (await post('/wallets/nonce', { address: account.address }, session.accessToken)).json();
    expect(challenge.message).toContain(`Nonce: ${challenge.nonce}`);
    expect(challenge.message).toContain('finorbit.app wants you to sign in');
    const wrong = await post('/wallets/verify', { nonce: challenge.nonce, signature: await other.signMessage({ message: challenge.message }) }, session.accessToken);
    expect(wrong.json()).toEqual({ code: 'signature_mismatch' });
    // the failed attempt spent the nonce
    const retry = await post('/wallets/verify', { nonce: challenge.nonce, signature: await account.signMessage({ message: challenge.message }) }, session.accessToken);
    expect(retry.json()).toEqual({ code: 'nonce_invalid' });
    expect((await post('/wallets/nonce', { address: '0x123' }, session.accessToken)).statusCode).toBe(422);
  });

  it('refuses a nonce that belongs to someone else', async () => {
    const a = await google({ sub: 'g-a', email: 'a@example.com' });
    const b = await google({ sub: 'g-b', email: 'b@example.com' });
    const account = privateKeyToAccount(generatePrivateKey());
    const challenge = (await post('/wallets/nonce', { address: account.address }, a.accessToken)).json();
    const stolen = await post('/wallets/verify', { nonce: challenge.nonce, signature: await account.signMessage({ message: challenge.message }) }, b.accessToken);
    expect(stolen.json()).toEqual({ code: 'nonce_invalid' });
  });

  it('allows one account per wallet', async () => {
    const a = await google({ sub: 'g-a', email: 'a@example.com' });
    const b = await google({ sub: 'g-b', email: 'b@example.com' });
    const { account } = await linkWallet(a.accessToken);
    const taken = await linkWallet(b.accessToken, account);
    expect(taken.res.statusCode).toBe(409);
    expect(taken.res.json()).toEqual({ code: 'wallet_taken' });
  });

  it('pays out only to a proven wallet and falls back when it is removed', async () => {
    const session = await google();
    const first = (await linkWallet(session.accessToken)).account;
    const second = (await linkWallet(session.accessToken)).account;
    const stranger = privateKeyToAccount(generatePrivateKey());
    expect((await call('PUT', '/wallets/payout', session.accessToken, { address: stranger.address })).statusCode).toBe(409);
    const picked = await call('PUT', '/wallets/payout', session.accessToken, { address: second.address });
    expect(picked.json().wallets.map((w: { payout: boolean }) => w.payout)).toEqual([false, true]);
    expect((await call('DELETE', `/wallets/${second.address}`, session.accessToken)).statusCode).toBe(204);
    const left = (await call('GET', '/wallets', session.accessToken)).json().wallets;
    expect(left).toEqual([expect.objectContaining({ address: first.address, payout: true })]);
    expect((await call('DELETE', `/wallets/${second.address}`, session.accessToken)).statusCode).toBe(404);
  });
});

describe('account deletion', () => {
  it('erases the person, ends every session and frees their wallets', async () => {
    const session = await google();
    const { account } = await linkWallet(session.accessToken);
    expect((await call('DELETE', '/me', session.accessToken)).statusCode).toBe(204);
    expect((await call('GET', '/me', session.accessToken)).statusCode).toBe(401);
    expect((await post('/auth/refresh', { refreshToken: session.refreshToken })).statusCode).toBe(401);

    const again = await google();
    expect(again.user.id).not.toBe(session.user.id);
    expect((await linkWallet(again.accessToken, account)).res.statusCode).toBe(200);

    const { rows } = await pool.query('select status, external_id, name from core.users where id = $1', [session.user.id]);
    expect(rows[0]).toEqual({ status: 'deleted', external_id: null, name: null });
  });
});
