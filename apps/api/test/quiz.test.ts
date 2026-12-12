import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { SessionResponse, type CampaignInput, type EligibilityEntry } from '@finscope/contracts';
import { Pool } from 'pg';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { POOL } from '../src/shared/db/tokens.js';
import { buildApp, idToken } from './support.js';

let app: NestFastifyApplication;
let pool: Pool;

beforeAll(async () => {
  app = await buildApp(inject('databaseUrl'));
  pool = app.get<Pool>(POOL);
});
afterAll(() => app.close());

let nextClient = 0;
const client = () => `6.6.6.6, 10.2.${Math.floor(++nextClient / 250)}.${nextClient % 250}`;
type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';
const api = (method: Method, url: string, token?: string, payload?: unknown) =>
  app.inject({
    method,
    url,
    headers: { 'x-forwarded-for': client(), ...(token ? { authorization: `Bearer ${token}` } : {}) },
    ...(payload === undefined ? {} : { payload: payload as object }),
  });

let nextUser = 0;
async function newUser(email?: string) {
  const n = ++nextUser;
  const res = await api('POST', '/auth/google', undefined, {
    idToken: await idToken({ sub: `quiz-${n}-${Date.now()}`, email: email ?? `user${n}.${Date.now()}@example.com` }),
  });
  return SessionResponse.parse(res.json());
}
const text = (s: string) => ({ tr: `${s} (tr)`, en: `${s} (en)` });

const QUESTIONS = [0, 1, 2].map((i) => ({
  prompt: text(`Question ${i}`),
  options: [text(`a${i}`), text(`b${i}`), text(`c${i}`), text(`d${i}`)],
  correctIndex: i + 1, // different per question so a client that guesses "always the second option" fails
}));

let admin: Awaited<ReturnType<typeof newUser>>;
beforeAll(async () => {
  admin = await newUser('admin@example.com');
});

async function createAndPublish(input: Partial<CampaignInput> & { eligible?: EligibilityEntry[] }) {
  const { eligible, ...rest } = input;
  const body: CampaignInput = {
    title: text('Campaign'), isOnboarding: false, penaltySeconds: 30, questions: QUESTIONS, content: [],
    tiers: [{ name: 'Gold', rewardPerUser: '10', maxWinners: 5 }],
    opensAt: new Date(Date.now() - 60_000).toISOString(),
    closesAt: new Date(Date.now() + 3_600_000).toISOString(),
    tokenAddress: '0x55d398326f99059ff775485246999027b3197955',
    ...rest,
  };
  if (body.isOnboarding) {
    delete body.opensAt;
    delete body.closesAt;
    delete body.tokenAddress;
  }
  const saved = await api('PUT', '/admin/campaigns/0', admin.accessToken, body);
  expect(saved.statusCode, saved.body).toBe(200);
  const id = saved.json().id as number;
  if (eligible) expect((await api('PUT', `/admin/campaigns/${id}/eligibility`, admin.accessToken, { entries: eligible })).statusCode).toBe(200);
  const published = await api('POST', `/admin/campaigns/${id}/publish`, admin.accessToken);
  return { id, published };
}

/** Proves `account` for the signed-in user. */
async function linkWallet(token: string, account: ReturnType<typeof privateKeyToAccount>) {
  const challenge = (await api('POST', '/wallets/nonce', token, { address: account.address })).json();
  return api('POST', '/wallets/verify', token, {
    nonce: challenge.nonce, signature: await account.signMessage({ message: challenge.message }),
  });
}

/** A participant with a proven wallet; returns what is needed to play. */
async function participant(email?: string) {
  const session = await newUser(email);
  const account = privateKeyToAccount(generatePrivateKey());
  expect((await linkWallet(session.accessToken, account)).statusCode).toBe(200);
  return { ...session, account, token: session.accessToken };
}

/** Plays a campaign using the real answer key (the admin's view), through the participant API only. */
async function play(token: string, campaignId: number, key: typeof QUESTIONS, { wrongFirst = false } = {}) {
  let last;
  for (let step = 0; ; step++) {
    const q = (await api('GET', `/campaigns/${campaignId}/question`, token)).json();
    const questionIdx = key.findIndex((k) => k.prompt.tr === q.prompt.tr);
    const correctText = key[questionIdx]!.options[key[questionIdx]!.correctIndex]!.tr;
    const shownCorrect = q.options.findIndex((o: { tr: string }) => o.tr === correctText);
    const option = wrongFirst && step === 0 ? (shownCorrect + 1) % q.options.length : shownCorrect;
    last = await api('POST', `/campaigns/${campaignId}/answers`, token, { questionId: q.id, option, idemKey: `k-${step}-${Math.random().toString(36).slice(2)}` });
    if (wrongFirst && step === 0) return last;
    if (last.json().finished || last.statusCode !== 200) return last;
  }
}

describe('admin', () => {
  it('is closed to everyone but the allowlist', async () => {
    const stranger = await newUser();
    expect((await api('GET', '/admin/campaigns')).statusCode).toBe(401);
    expect((await api('GET', '/admin/campaigns', stranger.accessToken)).json()).toEqual({ code: 'not_admin' });
    expect((await api('GET', '/admin/campaigns', admin.accessToken)).statusCode).toBe(200);
  });

  it('refuses to publish what is incomplete and says why', async () => {
    const { published } = await createAndPublish({ tiers: [], questions: [] });
    expect(published.statusCode).toBe(422);
    expect(published.json().details.problems).toEqual(expect.arrayContaining(['no_questions', 'no_tiers', 'no_eligible_wallets']));
  });

  it('locks a published campaign: no edits, no new eligibility, and the database agrees', async () => {
    const who = await participant();
    const { id, published } = await createAndPublish({ eligible: [{ address: who.account.address, tierPosition: 0 }] });
    expect(published.statusCode).toBe(200);
    expect(published.json().status).toBe('published');
    const edit = await api('PUT', `/admin/campaigns/${id}`, admin.accessToken, { title: text('x'), isOnboarding: false, penaltySeconds: 30, questions: [], tiers: [] });
    expect(edit.json()).toEqual({ code: 'campaign_locked' });
    const elig = await api('PUT', `/admin/campaigns/${id}/eligibility`, admin.accessToken, { entries: [] });
    expect(elig.json()).toEqual({ code: 'campaign_locked' });
    await expect(pool.query('delete from core.campaign_questions where campaign_id = $1', [id])).rejects.toThrow('campaign_locked');
    await expect(pool.query("update core.campaign_tiers set max_winners = 99 where campaign_id = $1", [id])).rejects.toThrow('campaign_locked');
  });
});

describe('intro campaign', () => {
  it('is the only thing a new account sees, and solving it activates the account', async () => {
    await pool.query("update core.campaigns set status = 'closed' where is_onboarding and status = 'published'");
    const { id } = await createAndPublish({ isOnboarding: true, tiers: [] });
    const listed = await participant();
    const other = await createAndPublish({ eligible: [{ address: listed.account.address, tierPosition: 0 }] });

    const user = await newUser();
    const list = (await api('GET', '/campaigns', user.accessToken)).json();
    expect(list.onboardingRequired).toBe(true);
    expect(list.campaigns.map((c: { id: number }) => c.id)).toEqual([id]);
    // other campaigns do not exist as far as an inactive account can tell
    expect((await api('POST', `/campaigns/${other.id}/join`, user.accessToken)).json()).toEqual({ code: 'campaign_not_found' });

    expect((await api('POST', `/campaigns/${id}/join`, user.accessToken)).statusCode).toBe(200);
    const done = await play(user.accessToken, id, QUESTIONS);
    expect(done.json()).toMatchObject({ correct: true, finished: true, outcome: 'done', slotNo: null });

    expect((await api('GET', '/me', user.accessToken)).json().onboarded).toBe(true);
    const after = (await api('GET', '/campaigns', user.accessToken)).json();
    expect(after.onboardingRequired).toBe(false);
    expect(after.campaigns.map((c: { id: number }) => c.id)).toContain(other.id);
  });

  it('is replaced by a newly published intro: the old one closes, people who solved it stay onboarded', async () => {
    await pool.query("update core.campaigns set status = 'closed' where is_onboarding and status = 'published'");
    const first = await createAndPublish({ isOnboarding: true, tiers: [] });
    const solver = await newUser();
    await api('POST', `/campaigns/${first.id}/join`, solver.accessToken);
    await play(solver.accessToken, first.id, QUESTIONS);
    const second = await createAndPublish({ isOnboarding: true, tiers: [] });
    const { rows } = await pool.query('select id::int as id, status from core.campaigns where id = any($1) order by id', [[first.id, second.id]]);
    expect(rows).toEqual([{ id: first.id, status: 'closed' }, { id: second.id, status: 'published' }]);
    // a new account gets the new intro; the one who solved the old one is not asked again
    const fresh = (await api('GET', '/campaigns', (await newUser()).accessToken)).json();
    expect(fresh.campaigns.map((c: { id: number }) => c.id)).toEqual([second.id]);
    expect((await api('GET', '/campaigns', solver.accessToken)).json().onboardingRequired).toBe(false);
  });
});

describe('quiz', () => {
  it('turns away people outside the frozen list and tells them why', async () => {
    const insider = await participant();
    const outsider = await participant();
    const { id } = await createAndPublish({ eligible: [{ address: insider.account.address, tierPosition: 0 }] });
    await pool.query('update core.users set onboarded_at = now() where id = any($1)', [[insider.user.id, outsider.user.id]]);

    const view = (await api('GET', `/campaigns/${id}`, outsider.token)).json();
    expect(view.eligibility).toEqual({ eligible: false, tier: null });
    expect((await api('POST', `/campaigns/${id}/join`, outsider.token)).json()).toEqual({ code: 'not_eligible' });
    const mine = (await api('GET', `/campaigns/${id}`, insider.token)).json();
    expect(mine.eligibility).toEqual({ eligible: true, tier: { name: 'Gold', rewardPerUser: '10.000000', maxWinners: 5 } });
  });

  it('freezes the list as accounts at publish: handing the wallet to another account lets nobody new in', async () => {
    const owner = await participant();
    const { id, published } = await createAndPublish({ eligible: [{ address: owner.account.address, tierPosition: 0 }] });
    expect(published.statusCode, published.body).toBe(200);
    expect(published.json().eligibleAccounts).toBe(1);

    // the owner lets go of the listed wallet and a fresh account proves it
    expect((await api('DELETE', `/wallets/${owner.account.address}`, owner.token)).statusCode).toBe(204);
    const taker = await newUser();
    expect((await linkWallet(taker.accessToken, owner.account)).statusCode).toBe(200);
    // and someone who only now links a brand new wallet is no better off
    const late = await participant();
    await pool.query('update core.users set onboarded_at = now() where id = any($1)', [[owner.user.id, taker.user.id, late.user.id]]);

    for (const token of [taker.accessToken, late.token]) {
      expect((await api('GET', `/campaigns/${id}`, token)).json().eligibility).toEqual({ eligible: false, tier: null });
      expect((await api('POST', `/campaigns/${id}/join`, token)).json()).toEqual({ code: 'not_eligible' });
    }
    // the account frozen in keeps its place, whatever wallets it holds today
    expect((await linkWallet(owner.token, privateKeyToAccount(generatePrivateKey()))).statusCode).toBe(200); // somewhere to be paid
    expect((await api('POST', `/campaigns/${id}/join`, owner.token)).statusCode).toBe(200);
    const done = await play(owner.token, id, QUESTIONS);
    expect(done.json()).toMatchObject({ finished: true, outcome: 'won', slotNo: 1 });
  });

  it('gives an account that owns several listed wallets one place, in its best tier', async () => {
    const owner = await participant();
    const second = privateKeyToAccount(generatePrivateKey());
    expect((await linkWallet(owner.token, second)).statusCode).toBe(200);
    const { id, published } = await createAndPublish({
      tiers: [{ name: 'Gold', rewardPerUser: '10', maxWinners: 5 }, { name: 'Silver', rewardPerUser: '5', maxWinners: 5 }],
      eligible: [{ address: owner.account.address, tierPosition: 1 }, { address: second.address, tierPosition: 0 }],
    });
    expect(published.json().eligibleCount).toBe(2);
    expect(published.json().eligibleAccounts).toBe(1);
    await pool.query('update core.users set onboarded_at = now() where id = $1', [owner.user.id]);
    expect((await api('GET', `/campaigns/${id}`, owner.token)).json().eligibility.tier.name).toBe('Gold');
  });

  it('takes accounts named by the analysis as they are, whatever wallets they hold', async () => {
    const named = await newUser(); // no wallet at all: the analysis cut the segment from the account's data
    const walletOwner = await participant();
    const { id, published } = await createAndPublish({
      tiers: [{ name: 'Gold', rewardPerUser: '10', maxWinners: 5 }, { name: 'Silver', rewardPerUser: '5', maxWinners: 5 }],
      // the same account named twice keeps its better tier; a named account is not also let in by a wallet
      eligible: [{ userId: named.user.id, tierPosition: 1 }, { userId: named.user.id, tierPosition: 0 }, { address: walletOwner.account.address, tierPosition: 1 }],
    });
    expect(published.statusCode, published.body).toBe(200);
    expect(published.json()).toMatchObject({ eligibleCount: 2, eligibleAccounts: 2 });
    await pool.query('update core.users set onboarded_at = now() where id = any($1)', [[named.user.id, walletOwner.user.id]]);
    expect((await api('GET', `/campaigns/${id}`, named.accessToken)).json().eligibility.tier.name).toBe('Gold');
    expect((await api('GET', `/campaigns/${id}`, walletOwner.token)).json().eligibility.tier.name).toBe('Silver');
    const outsider = await participant();
    await pool.query('update core.users set onboarded_at = now() where id = $1', [outsider.user.id]);
    expect((await api('POST', `/campaigns/${id}/join`, outsider.token)).json()).toEqual({ code: 'not_eligible' });
  });

  it('refuses to publish when no listed wallet belongs to an account yet', async () => {
    const { published } = await createAndPublish({ eligible: [{ address: privateKeyToAccount(generatePrivateKey()).address, tierPosition: 0 }] });
    expect(published.statusCode).toBe(422);
    expect(published.json().details.problems).toEqual(['no_eligible_accounts']);
  });

  it('keeps the answer key out of every participant response', async () => {
    const who = await participant();
    const { id } = await createAndPublish({ eligible: [{ address: who.account.address, tierPosition: 0 }] });
    await pool.query('update core.users set onboarded_at = now() where id = $1', [who.user.id]);
    const seen = [
      await api('GET', `/campaigns/${id}`, who.token),
      await api('GET', '/campaigns', who.token),
      await api('POST', `/campaigns/${id}/join`, who.token),
      await api('GET', `/campaigns/${id}/question`, who.token),
      await api('GET', `/campaigns/${id}/live`, who.token),
    ];
    const q = seen[3]!.json();
    seen.push(await api('POST', `/campaigns/${id}/answers`, who.token, { questionId: q.id, option: 0, idemKey: 'leak-check-1' }));
    for (const res of seen) {
      expect(res.statusCode).toBe(200);
      expect(res.body).not.toMatch(/correctIndex|correct_index|isTrue|answerKey/i);
      // the only "correct" a participant ever learns is whether their own answer was
      if (!res.body.includes('"retryAfterMs"')) expect(res.body).not.toMatch(/correct/i);
    }
  });

  it('gives different people different option orders', async () => {
    const campaign = await createAndPublish({ eligible: [] as never });
    expect(campaign.published.statusCode).toBe(422); // no eligible wallets yet; shuffling is covered below
    const people = await Promise.all(Array.from({ length: 6 }, () => participant()));
    const { id } = await createAndPublish({ eligible: people.map((p) => ({ address: p.account.address, tierPosition: 0 })) });
    await pool.query('update core.users set onboarded_at = now() where id = any($1)', [people.map((p) => p.user.id)]);
    const orders = new Set<string>();
    for (const p of people) {
      await api('POST', `/campaigns/${id}/join`, p.token);
      const q = (await api('GET', `/campaigns/${id}/question`, p.token)).json();
      orders.add(`${q.id}:${q.options.map((o: { tr: string }) => o.tr).join('|')}`);
    }
    expect(orders.size).toBeGreaterThan(1);
  });

  it('holds the campaign until it opens and after it closes', async () => {
    const who = await participant();
    const soon = await createAndPublish({
      opensAt: new Date(Date.now() + 600_000).toISOString(),
      closesAt: new Date(Date.now() + 1_200_000).toISOString(),
      eligible: [{ address: who.account.address, tierPosition: 0 }],
    });
    await pool.query('update core.users set onboarded_at = now() where id = $1', [who.user.id]);
    const lobby = await api('POST', `/campaigns/${soon.id}/join`, who.token);
    expect(lobby.json()).toMatchObject({ phase: 'upcoming', joined: true });
    expect(lobby.json().opensInMs).toBeGreaterThan(590_000);
    const early = await api('GET', `/campaigns/${soon.id}/question`, who.token);
    expect(early.statusCode).toBe(409);
    expect(early.json().code).toBe('campaign_not_open');
    await api('POST', `/admin/campaigns/${soon.id}/close`, admin.accessToken);
    expect((await api('POST', `/campaigns/${soon.id}/join`, who.token)).json()).toEqual({ code: 'campaign_closed' });
  });

  it('locks someone out for the penalty after a wrong answer, and a retry gets the same reply', async () => {
    const who = await participant();
    const { id } = await createAndPublish({ penaltySeconds: 30, eligible: [{ address: who.account.address, tierPosition: 0 }] });
    await pool.query('update core.users set onboarded_at = now() where id = $1', [who.user.id]);
    await api('POST', `/campaigns/${id}/join`, who.token);

    const wrong = await play(who.token, id, QUESTIONS, { wrongFirst: true });
    expect(wrong.json()).toMatchObject({ correct: false, finished: false });
    expect(wrong.json().retryAfterMs).toBeGreaterThan(25_000);
    const q = (await api('GET', `/campaigns/${id}/question`, who.token)).json();
    expect(q.lockedForMs).toBeGreaterThan(25_000);
    const tooSoon = await api('POST', `/campaigns/${id}/answers`, who.token, { questionId: q.id, option: 0, idemKey: 'during-lockout-1' });
    expect(tooSoon.statusCode).toBe(409);
    expect(tooSoon.json().code).toBe('locked_out');

    // the same request sent again (lost response, app retry) is answered from the record, not re-judged
    const key = 'retry-me-12345';
    await pool.query("update core.participations set lockout_until = null where user_id = $1", [who.user.id]);
    const first = await api('POST', `/campaigns/${id}/answers`, who.token, { questionId: q.id, option: 0, idemKey: key });
    const again = await api('POST', `/campaigns/${id}/answers`, who.token, { questionId: q.id, option: 0, idemKey: key });
    expect(again.json()).toEqual(first.json());
    const { rows } = await pool.query('select count(*)::int as n from core.answers a join core.participations p on p.id = a.participation_id where p.user_id = $1 and a.idem_key = $2', [who.user.id, key]);
    expect(rows[0].n).toBe(1);
  });

  it('times the answer from the end of the lockout, so reading during it and firing at once is flagged', async () => {
    const who = await participant();
    const { id } = await createAndPublish({ penaltySeconds: 30, eligible: [{ address: who.account.address, tierPosition: 0 }] });
    await pool.query('update core.users set onboarded_at = now() where id = $1', [who.user.id]);
    await api('POST', `/campaigns/${id}/join`, who.token);
    await play(who.token, id, QUESTIONS, { wrongFirst: true });
    const q = (await api('GET', `/campaigns/${id}/question`, who.token)).json();
    const key = QUESTIONS.find((k) => k.prompt.tr === q.prompt.tr)!;
    const right = q.options.findIndex((o: { tr: string }) => o.tr === key.options[key.correctIndex]!.tr);
    // the wrong answer moved the timer to the moment answering is allowed again
    const timer = (await pool.query('select abs(extract(epoch from served_at - lockout_until)) < 0.001 as same from core.participations where user_id = $1', [who.user.id])).rows[0];
    expect(timer.same).toBe(true)
    // the lockout ends now; the answer is fired straight away, without asking for the question again
    await pool.query("update core.participations set lockout_until = clock_timestamp(), served_at = clock_timestamp() where user_id = $1", [who.user.id]);
    expect((await api('POST', `/campaigns/${id}/answers`, who.token, { questionId: q.id, option: right, idemKey: 'at-unlock-123' })).json().correct).toBe(true);
    const { rows } = await pool.query('select flags from core.participations where user_id = $1', [who.user.id]);
    expect(rows[0].flags).toContain('fast_answer');
  });

  it('refuses a campaign without a real penalty, and keeps live counts behind the intro like the campaign itself', async () => {
    const saved = await api('PUT', '/admin/campaigns/0', admin.accessToken, { title: text('x'), isOnboarding: false, penaltySeconds: 0, questions: [], tiers: [] });
    expect(saved.statusCode).toBe(422);
    const who = await participant();
    const { id } = await createAndPublish({ eligible: [{ address: who.account.address, tierPosition: 0 }] });
    expect((await api('GET', `/campaigns/${id}/live`, who.token)).json()).toEqual({ code: 'campaign_not_found' });
    await pool.query('update core.users set onboarded_at = now() where id = $1', [who.user.id]);
    expect((await api('GET', `/campaigns/${id}/live`, who.token)).statusCode).toBe(200);
  });

  it('refuses answers to a question that is not the current one, and options that were never shown', async () => {
    const who = await participant();
    const { id } = await createAndPublish({ eligible: [{ address: who.account.address, tierPosition: 0 }] });
    await pool.query('update core.users set onboarded_at = now() where id = $1', [who.user.id]);
    await api('POST', `/campaigns/${id}/join`, who.token);
    const q = (await api('GET', `/campaigns/${id}/question`, who.token)).json();
    expect((await api('POST', `/campaigns/${id}/answers`, who.token, { questionId: q.id + 999, option: 0, idemKey: 'wrong-question-1' })).json()).toEqual({ code: 'wrong_question' });
    expect((await api('POST', `/campaigns/${id}/answers`, who.token, { questionId: q.id, option: 5, idemKey: 'bad-option-12' })).json()).toEqual({ code: 'invalid_option' });
  });

  it('gives exactly N winners when many finish at once', async () => {
    const N = 5;
    const people = await Promise.all(Array.from({ length: 24 }, () => participant()));
    const { id } = await createAndPublish({
      tiers: [{ name: 'Gold', rewardPerUser: '10', maxWinners: N }],
      eligible: people.map((p) => ({ address: p.account.address, tierPosition: 0 })),
    });
    await pool.query('update core.users set onboarded_at = now() where id = any($1)', [people.map((p) => p.user.id)]);
    for (const p of people) await api('POST', `/campaigns/${id}/join`, p.token);

    const finals = await Promise.all(people.map((p) => play(p.token, id, QUESTIONS)));
    const outcomes = finals.map((r) => r.json());
    expect(outcomes.every((o) => o.finished)).toBe(true);
    const winners = outcomes.filter((o) => o.outcome === 'won');
    expect(winners).toHaveLength(N);
    expect(winners.map((w) => w.slotNo).sort()).toEqual([1, 2, 3, 4, 5]);
    expect(outcomes.filter((o) => o.outcome === 'full')).toHaveLength(people.length - N);

    const live = (await api('GET', `/campaigns/${id}/live`, people[0]!.token)).json();
    expect(live.tiers).toEqual([{ name: 'Gold', maxWinners: N, filled: N }]);
    const { rows } = await pool.query("select count(*)::int as n from core.participations where campaign_id = $1 and outcome = 'won'", [id]);
    expect(rows[0].n).toBe(N);
    // each person sees their own result
    for (const [i, p] of people.entries()) {
      const mine = (await api('GET', `/campaigns/${id}/result`, p.token)).json();
      expect(mine.outcome).toBe(outcomes[i].outcome);
    }
    // 24 people playing at once: this checks correctness under contention, not speed, and CI runs other suites alongside
  }, 30_000);

  it('flags answers that come faster than a person can read', async () => {
    const who = await participant();
    const { id } = await createAndPublish({ eligible: [{ address: who.account.address, tierPosition: 0 }] });
    await pool.query('update core.users set onboarded_at = now() where id = $1', [who.user.id]);
    await api('POST', `/campaigns/${id}/join`, who.token);
    await play(who.token, id, QUESTIONS);
    const { rows } = await pool.query('select flags from core.participations where user_id = $1', [who.user.id]);
    expect(rows[0].flags).toContain('fast_answer');
  });
});
