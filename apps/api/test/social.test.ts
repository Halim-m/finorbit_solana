import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { POOL } from '../src/shared/db/tokens.js';
import { TELEGRAM_API, X_API, X_OAUTH, type XIdentity, type XRequestToken } from '../src/modules/social/index.js';
import { createFlow } from './flow.js';
import { buildApp } from './support.js';

let app: NestFastifyApplication;
let pool: Pool;
const flow = createFlow(() => app, 'so');
let admin: Awaited<ReturnType<typeof flow.newUser>>;

const SECRET = 'webhook-secret-of-16+chars';
const members = new Set<string>();
const follows = new Set<string>();
const sent: { chat: string; text: string }[] = [];
const state = { telegram: true, x: true };
const telegram = {
  configured: () => state.telegram, botUsername: () => 'finscope_bot',
  isMember: async (channel: string, id: string) => members.has(`${channel}:${id}`),
  send: async (chat: string, text: string) => { sent.push({ chat, text }); },
  setWebhook: async () => undefined,
  // getChat: what Telegram says about an account (used for links that did not keep a name)
  displayName: async (id: string) => `Kişi ${id}`,
};
const x = {
  configured: () => state.x,
  follows: async (u: string, target: string) => follows.has(`${u}>${target}`),
};
// X's OAuth 1.0a endpoints: request tokens it handed out (with their secrets), and a verifier X "issued" -> who
// approved, or 'down' when X fails
const issued = new Map<string, string>();
const xVerifiers = new Map<string, XIdentity | 'down'>();
const requested: string[] = [];
const exchanged: { token: string; secret: string; verifier: string }[] = [];
const xHealth = { requestToken: true };
let tokenNo = 0;
const xOAuth = {
  requestToken: async (callbackUrl: string): Promise<XRequestToken> => {
    requested.push(callbackUrl);
    if (!xHealth.requestToken) throw new Error('X said no');
    const t = { token: `rt${++tokenNo}x${Math.random().toString(36).slice(2)}`, secret: `rts-${tokenNo}` };
    issued.set(t.token, t.secret);
    return t;
  },
  identify: async (t: XRequestToken, verifier: string) => {
    exchanged.push({ ...t, verifier });
    const who = xVerifiers.get(verifier);
    if (issued.get(t.token) !== t.secret || !who || who === 'down') throw new Error('X said no');
    return who;
  },
};
const X_ENV = { X_API_KEY: 'x-consumer-key', X_API_SECRET: 'x-consumer-secret' };
const CALLBACK = 'https://api.finorbit.app/social/x/callback';
const APP_ORIGIN = 'https://finorbit.app';
const APP = `${APP_ORIGIN}/account/`; // where the browser returns when the start named no page

beforeAll(async () => {
  app = await buildApp(inject('databaseUrl'), { TELEGRAM_WEBHOOK_SECRET: SECRET, ...X_ENV }, [[TELEGRAM_API, telegram], [X_API, x], [X_OAUTH, xOAuth]]);
  pool = app.get<Pool>(POOL);
  admin = await flow.newUser('admin@example.com');
});
afterAll(() => app.close());

const hook = (secret: string | undefined, text: string, from: number, who: { username?: string; first_name?: string } = {}) =>
  app.inject({ method: 'POST', url: '/social/telegram/webhook', headers: secret ? { 'x-telegram-bot-api-secret-token': secret } : {}, payload: { message: { text, chat: { id: from }, from: { id: from, ...who } } } });
/** Starts "Sign in with X" and returns the request token the browser carries to X's authorize page. */
async function xStart(token: string, body?: { returnTo?: string }) {
  const res = await flow.api('POST', '/social/x/start', token, body);
  expect(res.statusCode).toBe(200);
  const url = new URL(res.json().url as string);
  expect(url.origin + url.pathname).toBe('https://api.x.com/oauth/authenticate');
  return { url, token: url.searchParams.get('oauth_token')! };
}
/** X sending the browser back; returns where the API sent it next. */
async function xBack(query: Record<string, string>) {
  const res = await flow.api('GET', `/social/x/callback?${new URLSearchParams(query)}`);
  expect(res.statusCode).toBe(302);
  return res.headers.location as string;
}
/** The person approved on X: X sends the browser back with the request token and a verifier for this identity. */
async function xApprove(token: string, verifier: string, who?: XIdentity | 'down') {
  if (who) xVerifiers.set(verifier, who);
  return xBack({ oauth_token: token, oauth_verifier: verifier });
}
const xLinked = async (token: string) => (await flow.api('GET', '/social', token)).json().x as string | null;

const socialStatus = async (campaignId: number, userId: number) =>
  (await pool.query('select social_status from core.entitlements where campaign_id = $1 and user_id = $2', [campaignId, userId])).rows[0]?.social_status as string;

async function winnerWithSteps() {
  const w = await flow.participant();
  await pool.query('update core.users set onboarded_at = now() where id = $1', [w.user.id]);
  const { id } = await flow.createAndPublish(admin.accessToken, { eligible: [{ address: w.account.address, tierPosition: 0 }] });
  expect((await flow.api('POST', `/admin/campaigns/${id}/requirements`, admin.accessToken, { kind: 'telegram_join', target: '@finscope_news' })).statusCode).toBe(201);
  expect((await flow.api('POST', `/admin/campaigns/${id}/requirements`, admin.accessToken, { kind: 'x_follow', target: 'finscope' })).statusCode).toBe(201);
  await flow.api('POST', `/campaigns/${id}/join`, w.token);
  const done = await flow.play(w.token, id);
  expect(done.json().outcome).toBe('won');
  return { ...w, campaignId: id as number };
}

describe('reward steps', () => {
  it('holds a winner at pending until they link Telegram and X and pass every step', async () => {
    const w = await winnerWithSteps();
    expect(await socialStatus(w.campaignId, w.user.id)).toBe('pending');

    const steps = (await flow.api('GET', `/campaigns/${w.campaignId}/steps`, w.token)).json();
    expect(steps).toMatchObject({ status: 'pending', social: { telegram: false, x: null, providers: { telegram: true, x: true } } });
    expect(steps.requirements).toEqual([{ id: expect.any(Number), kind: 'telegram_join', target: 'finscope_news', done: false }, { id: expect.any(Number), kind: 'x_follow', target: 'finscope', done: false }]);

    // Telegram: the bot link carries a code; only Telegram's secret may deliver it
    const url = (await flow.api('POST', '/social/telegram/start', w.token)).json().url as string;
    expect(url).toMatch(/^https:\/\/t\.me\/finscope_bot\?start=[\w-]{8,}$/);
    const code = url.split('start=')[1]!;
    expect((await hook(undefined, `/start ${code}`, 777)).statusCode).toBe(403);
    expect((await hook('wrong-secret-wrong-secret', `/start ${code}`, 777)).statusCode).toBe(403);
    expect((await hook(SECRET, `/start ${code}`, 777)).statusCode).toBe(200);
    expect(sent.at(-1)?.chat).toBe('777');
    // nothing is linked until the account owner types the code the bot sent to that Telegram account
    expect((await flow.api('GET', '/social', w.token)).json().telegram).toBe(false);
    const confirm = /(\d{6})/.exec(sent.at(-1)!.text)![1]!;
    expect((await flow.api('POST', '/social/telegram/confirm', w.token, { code: confirm === '000000' ? '111111' : '000000' })).json()).toEqual({ code: 'invalid_code' });
    // the update carried no name, so the account is looked up once and the answer kept
    expect((await flow.api('POST', '/social/telegram/confirm', w.token, { code: confirm })).json()).toMatchObject({ telegram: true, telegramName: 'Kişi 777' });
    // the link is single use
    expect((await hook(SECRET, `/start ${code}`, 888)).statusCode).toBe(200);
    expect(sent.at(-1)?.text).toContain('süresi dolmuş');
    // opening the bot by hand (no code) gets told where the link starts, and links nothing
    expect((await hook(SECRET, '/start', 999)).statusCode).toBe(200);
    expect(sent.at(-1)).toMatchObject({ chat: '999' });
    expect(sent.at(-1)?.text).toContain('Bağlı hesaplar');

    // X: "Sign in with X", approved on X's own page
    // started from the steps page, so the browser comes back there
    const { token: xt } = await xStart(w.token, { returnTo: `/steps/?id=${w.campaignId}` });
    expect(await xApprove(xt, 'ver-halim', { id: '1001', username: 'Halim' })).toBe(`${APP_ORIGIN}/steps/?id=${w.campaignId}&x=linked`);
    expect((await flow.api('GET', '/social', w.token)).json()).toMatchObject({ x: 'halim', telegram: true });

    // not a member and not following yet
    expect((await flow.api('POST', `/campaigns/${w.campaignId}/steps/verify`, w.token)).json()).toMatchObject({ status: 'pending' });
    members.add('finscope_news:777');
    expect((await flow.api('POST', `/campaigns/${w.campaignId}/steps/verify`, w.token)).json().requirements.map((r: { done: boolean }) => r.done)).toEqual([true, false]);
    expect(await socialStatus(w.campaignId, w.user.id)).toBe('pending');
    follows.add('halim>finscope');
    const ok = (await flow.api('POST', `/campaigns/${w.campaignId}/steps/verify`, w.token)).json();
    expect(ok.status).toBe('verified');
    expect(await socialStatus(w.campaignId, w.user.id)).toBe('verified');
  });

  it('does not let someone borrow another person\'s Telegram by getting them to tap a link', async () => {
    const attacker = await winnerWithSteps();
    const url = (await flow.api('POST', '/social/telegram/start', attacker.token)).json().url as string;
    // a channel member taps the attacker's link: the code goes to the member, not to the attacker
    await hook(SECRET, `/start ${url.split('start=')[1]}`, 5150);
    expect(sent.at(-1)?.chat).toBe('5150');
    expect((await flow.api('GET', '/social', attacker.token)).json().telegram).toBe(false);
    // guessing it is cut off after five tries
    for (let i = 0; i < 5; i++) await flow.api('POST', '/social/telegram/confirm', attacker.token, { code: String(100000 + i) });
    expect((await flow.api('POST', '/social/telegram/confirm', attacker.token, { code: /(\d{6})/.exec(sent.at(-1)!.text)![1]! })).json()).toEqual({ code: 'no_open_challenge' });
  });

  it('refuses a social account that already belongs to someone else, and says so when verification is unavailable', async () => {
    const a = await winnerWithSteps();
    const b = await winnerWithSteps();
    const link = async (w: typeof a, tgId: number) => {
      const url = (await flow.api('POST', '/social/telegram/start', w.token)).json().url as string;
      await hook(SECRET, `/start ${url.split('start=')[1]}`, tgId);
      return flow.api('POST', '/social/telegram/confirm', w.token, { code: /(\d{6})/.exec(sent.at(-1)!.text)![1]! });
    };
    await link(a, 4001);
    expect((await link(b, 4001)).json()).toEqual({ code: 'social_account_taken' });
    expect((await flow.api('GET', '/social', b.token)).json().telegram).toBe(false);

    state.x = false;
    try {
      expect((await flow.api('POST', '/social/x/start', a.token)).json()).toEqual({ code: 'provider_unavailable' });
      expect((await flow.api('GET', '/social', a.token)).json().providers.x).toBe(false);
      expect((await flow.api('POST', `/campaigns/${a.campaignId}/steps/verify`, a.token)).json().status).toBe('unavailable');
    } finally { state.x = true; }
  });

  it('is for winners only and the team alone sets the steps', async () => {
    const w = await winnerWithSteps();
    const other = await flow.participant();
    expect((await flow.api('GET', `/campaigns/${w.campaignId}/steps`, other.token)).json()).toEqual({ code: 'not_a_winner' });
    expect((await flow.api('POST', `/admin/campaigns/${w.campaignId}/requirements`, other.token, { kind: 'x_follow', target: 'finscope' })).statusCode).toBe(403);
    expect((await flow.api('POST', `/admin/campaigns/${w.campaignId}/requirements`, admin.accessToken, { kind: 'x_follow', target: 'no way!' })).statusCode).toBe(422);
    const list = (await flow.api('GET', `/admin/campaigns/${w.campaignId}/requirements`, admin.accessToken)).json().requirements as { id: number }[];
    expect(list).toHaveLength(2);
    expect((await flow.api('DELETE', `/admin/campaigns/${w.campaignId}/requirements/${list[0]!.id}`, admin.accessToken)).statusCode).toBe(204);
    expect((await flow.api('POST', '/admin/social/telegram/webhook', admin.accessToken)).statusCode).toBe(204);
    // deleting the account unlinks everything
    expect((await flow.api('DELETE', '/me', w.token)).statusCode).toBe(204);
    expect((await pool.query('select count(*)::int as n from core.social_links where user_id = $1', [w.user.id])).rows[0].n).toBe(0);
  });
});

describe('Sign in with X', () => {
  it('links the account that approved on X, and the request token works once', async () => {
    const u = await flow.newUser();
    expect((await flow.api('GET', '/social', u.accessToken)).json()).toMatchObject({ x: null, providers: { x: true } });
    const { url, token } = await xStart(u.accessToken);
    expect(Object.fromEntries(url.searchParams)).toEqual({ oauth_token: token });
    // the request token was asked for our callback
    expect(requested.at(-1)).toBe(CALLBACK);
    // only its hash is stored as the challenge code
    const open = (await pool.query("select code, payload from core.social_challenges where user_id = $1 and provider = 'x'", [u.user.id])).rows[0];
    expect(open.code).not.toContain(token);
    expect(open.code).toMatch(/^x1\.[\w-]{43}$/);

    expect(await xApprove(token, 'ver-ayse', { id: '2002', username: 'Ayse_K' })).toBe(`${APP}?x=linked`);
    // the verifier was traded with the request token and its secret
    expect(exchanged.at(-1)).toEqual({ token, secret: issued.get(token), verifier: 'ver-ayse' });
    expect(await xLinked(u.accessToken)).toBe('ayse_k');
    // the username for the follow check, the numeric id beside it, and nothing else
    expect((await pool.query("select external_id, subject from core.social_links where user_id = $1 and provider = 'x'", [u.user.id])).rows).toEqual([{ external_id: 'ayse_k', subject: '2002' }]);
    expect((await pool.query("select count(*)::int as n from core.social_challenges where user_id = $1 and provider = 'x'", [u.user.id])).rows[0].n).toBe(0);

    // replaying the same callback does nothing
    const before = exchanged.length;
    expect(await xApprove(token, 'ver-ayse')).toBe(`${APP}?x=error&reason=expired`);
    expect(exchanged.length).toBe(before);
  });

  it('turns away request tokens it did not hand out, or too old ones', async () => {
    const u = await flow.newUser();
    const { token } = await xStart(u.accessToken);
    xVerifiers.set('ver-bad', { id: '3003', username: 'mallory' });
    const before = exchanged.length;
    for (const bad of [undefined, '', 'nonsense', `${token}x`, token.slice(0, -1), token.toUpperCase(), 'a b']) {
      expect(await xBack({ ...(bad === undefined ? {} : { oauth_token: bad }), oauth_verifier: 'ver-bad' })).toBe(`${APP}?x=error&reason=expired`);
    }
    expect(exchanged.length).toBe(before);
    expect(await xLinked(u.accessToken)).toBeNull();

    // wrong guesses do not burn the real token, but ten minutes do
    await pool.query("update core.social_challenges set expires_at = now() - interval '1 second' where user_id = $1 and provider = 'x'", [u.user.id]);
    expect(await xApprove(token, 'ver-bad')).toBe(`${APP}?x=error&reason=expired`);
    expect(exchanged.length).toBe(before);
    expect(await xLinked(u.accessToken)).toBeNull();
    // a new start replaces the old token
    const first = await xStart(u.accessToken);
    const second = await xStart(u.accessToken);
    expect(await xApprove(first.token, 'ver-bad')).toBe(`${APP}?x=error&reason=expired`);
    expect(await xApprove(second.token, 'ver-bad')).toBe(`${APP}?x=linked`);
    expect(await xLinked(u.accessToken)).toBe('mallory');
  });

  it('says so when the person cancelled on X, and that token is used up', async () => {
    const u = await flow.newUser();
    const { token } = await xStart(u.accessToken);
    expect(await xBack({ denied: token })).toBe(`${APP}?x=error&reason=denied`);
    expect(await xApprove(token, 'ver-late', { id: '4004', username: 'late' })).toBe(`${APP}?x=error&reason=expired`);
    expect(await xLinked(u.accessToken)).toBeNull();
    // a cancel for a token we do not know still reads as a cancel
    expect(await xBack({ denied: 'unknown-token' })).toBe(`${APP}?x=error&reason=denied`);
  });

  it('keeps one X account to one Finorbit account, even under a new username', async () => {
    const a = await flow.newUser();
    const b = await flow.newUser();
    expect(await xApprove((await xStart(a.accessToken)).token, 'ver-a', { id: '5005', username: 'shared' })).toBe(`${APP}?x=linked`);
    expect(await xApprove((await xStart(b.accessToken)).token, 'ver-a')).toBe(`${APP}?x=error&reason=taken`);
    expect(await xApprove((await xStart(b.accessToken)).token, 'ver-renamed', { id: '5005', username: 'shared_renamed' })).toBe(`${APP}?x=error&reason=taken`);
    expect(await xLinked(b.accessToken)).toBeNull();
    // the owner linking again after a rename just updates the username
    expect(await xApprove((await xStart(a.accessToken)).token, 'ver-renamed')).toBe(`${APP}?x=linked`);
    expect(await xLinked(a.accessToken)).toBe('shared_renamed');
  });

  it('reports X failing as provider_error, and needs a signed-in start', async () => {
    const u = await flow.newUser();
    expect(await xApprove((await xStart(u.accessToken)).token, 'ver-down', 'down')).toBe(`${APP}?x=error&reason=provider_error`);
    // back without a verifier
    expect(await xBack({ oauth_token: (await xStart(u.accessToken)).token })).toBe(`${APP}?x=error&reason=provider_error`);
    expect(await xLinked(u.accessToken)).toBeNull();
    // X refusing the request token: the start says the provider is unavailable and leaves nothing open
    xHealth.requestToken = false;
    try {
      expect((await flow.api('POST', '/social/x/start', u.accessToken)).json()).toEqual({ code: 'provider_unavailable' });
    } finally { xHealth.requestToken = true; }
    expect((await pool.query("select count(*)::int as n from core.social_challenges where user_id = $1 and provider = 'x'", [u.user.id])).rows[0].n).toBe(0);
    expect((await flow.api('POST', '/social/x/start')).statusCode).toBe(401);
  });

  it('is unavailable until the X app is configured', async () => {
    // the OAuth 2.0 names of before are still accepted, and enable nothing
    const bare = await buildApp(inject('databaseUrl'), { X_CLIENT_ID: 'old-id', X_CLIENT_SECRET: 'old-secret' }, [[TELEGRAM_API, telegram], [X_API, x], [X_OAUTH, xOAuth]]);
    try {
      const u = await flow.newUser();
      const auth = { authorization: `Bearer ${u.accessToken}` };
      const before = requested.length;
      expect((await bare.inject({ method: 'GET', url: '/social', headers: auth })).json().providers).toEqual({ telegram: true, x: false });
      expect((await bare.inject({ method: 'POST', url: '/social/x/start', headers: auth })).json()).toEqual({ code: 'provider_unavailable' });
      expect(requested.length).toBe(before);
    } finally {
      await bare.close();
    }
  });

  it('returns only to a page of the web app', async () => {
    const u = await flow.newUser();
    for (const returnTo of ['https://evil.example/', '//evil.example/', '/\\evil.example', 'steps/', `/${'a'.repeat(200)}`]) {
      expect((await flow.api('POST', '/social/x/start', u.accessToken, { returnTo })).statusCode).toBe(422);
    }
    // the outcome lands on the page the link started from, cancelled or linked
    expect(await xBack({ denied: (await xStart(u.accessToken, { returnTo: '/steps/?id=9' })).token })).toBe(`${APP_ORIGIN}/steps/?id=9&x=error&reason=denied`);
    expect(await xApprove((await xStart(u.accessToken, { returnTo: '/steps/?id=9' })).token, 'ver-return', { id: '7007', username: 'returner' })).toBe(`${APP_ORIGIN}/steps/?id=9&x=linked`);
  });
});

describe('linked accounts', () => {
  it('lets the owner remove a Telegram or X link, and link again', async () => {
    const u = await flow.newUser();
    const auth = u.accessToken;
    await xApprove((await xStart(auth)).token, 'ver-unlink', { id: '6006', username: 'leaver' });
    const url = (await flow.api('POST', '/social/telegram/start', auth)).json().url as string;
    await hook(SECRET, `/start ${url.split('start=')[1]}`, 6006, { username: 'leaver_tg', first_name: 'Leaver' });
    await flow.api('POST', '/social/telegram/confirm', auth, { code: /(\d{6})/.exec(sent.at(-1)!.text)![1]! });
    expect((await flow.api('GET', '/social', auth)).json()).toMatchObject({ telegram: true, telegramName: '@leaver_tg', x: 'leaver' });

    expect((await flow.api('DELETE', '/social/x')).statusCode).toBe(401);
    const afterX = await flow.api('DELETE', '/social/x', auth);
    expect(afterX.statusCode).toBe(200);
    expect(afterX.json()).toMatchObject({ telegram: true, x: null });
    expect((await flow.api('DELETE', '/social/telegram', auth)).json()).toMatchObject({ telegram: false, telegramName: null, x: null });
    // removing what is not linked is fine
    expect((await flow.api('DELETE', '/social/x', auth)).statusCode).toBe(200);
    expect((await pool.query('select count(*)::int as n from core.social_links where user_id = $1', [u.user.id])).rows[0].n).toBe(0);

    // the X account is free again: someone else (or the same person) can link it
    const other = await flow.newUser();
    expect(await xApprove((await xStart(other.accessToken)).token, 'ver-unlink')).toBe(`${APP}?x=linked`);
    expect(await xLinked(other.accessToken)).toBe('leaver');
  });
});
