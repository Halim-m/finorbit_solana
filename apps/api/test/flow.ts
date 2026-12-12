import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { SessionResponse, type CampaignInput } from '@finscope/contracts';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { expect } from 'vitest';
import { idToken } from './support.js';

const text = (s: string) => ({ tr: `${s} (tr)`, en: `${s} (en)` });
export const QUESTIONS = [0, 1, 2].map((i) => ({
  prompt: text(`Question ${i}`), options: [text(`a${i}`), text(`b${i}`), text(`c${i}`), text(`d${i}`)], correctIndex: i + 1,
}));

/** Helpers that drive the API the way the apps do, for tests that need whole campaigns played out. */
export function createFlow(getApp: () => NestFastifyApplication, prefix: string) {
  let nextClient = 0;
  let nextUser = 0;
  const api = (method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, token?: string, payload?: unknown) =>
    getApp().inject({
      method, url,
      headers: { 'x-forwarded-for': `6.6.6.6, 10.${prefix}.${Math.floor(++nextClient / 250)}.${nextClient % 250}`, ...(token ? { authorization: `Bearer ${token}` } : {}) },
      ...(payload === undefined ? {} : { payload: payload as object }),
    });

  async function newUser(email?: string) {
    const n = ++nextUser;
    const res = await api('POST', '/auth/google', undefined, { idToken: await idToken({ sub: `${prefix}-${n}-${Date.now()}`, email: email ?? `${prefix}${n}.${Date.now()}@example.com` }) });
    return SessionResponse.parse(res.json());
  }

  async function participant(email?: string) {
    const session = await newUser(email);
    const account = privateKeyToAccount(generatePrivateKey());
    const challenge = (await api('POST', '/wallets/nonce', session.accessToken, { address: account.address })).json();
    const verified = await api('POST', '/wallets/verify', session.accessToken, { nonce: challenge.nonce, signature: await account.signMessage({ message: challenge.message }) });
    expect(verified.statusCode).toBe(200);
    return { ...session, account, token: session.accessToken };
  }

  async function createAndPublish(admin: string, input: Partial<CampaignInput> & { eligible?: { address: string; tierPosition: number }[] }) {
    const { eligible, ...rest } = input;
    const body: CampaignInput = {
      title: text('Campaign'), isOnboarding: false, penaltySeconds: 30, questions: QUESTIONS, content: [],
      tiers: [{ name: 'Gold', rewardPerUser: '10', maxWinners: 5 }],
      opensAt: new Date(Date.now() - 60_000).toISOString(), closesAt: new Date(Date.now() + 3_600_000).toISOString(),
      claimDeadline: new Date(Date.now() + 40 * 86_400_000).toISOString(),
      tokenAddress: '0x55d398326f99059ff775485246999027b3197955', ...rest,
    };
    const saved = await api('PUT', '/admin/campaigns/0', admin, body);
    expect(saved.statusCode, saved.body).toBe(200);
    const id = saved.json().id as number;
    if (eligible) expect((await api('PUT', `/admin/campaigns/${id}/eligibility`, admin, { entries: eligible })).statusCode).toBe(200);
    return { id, published: await api('POST', `/admin/campaigns/${id}/publish`, admin) };
  }

  async function play(token: string, campaignId: number, { wrongFirst = false } = {}) {
    for (let step = 0; ; step++) {
      const q = (await api('GET', `/campaigns/${campaignId}/question`, token)).json();
      const idx = QUESTIONS.findIndex((k) => k.prompt.tr === q.prompt.tr);
      const correct = QUESTIONS[idx]!.options[QUESTIONS[idx]!.correctIndex]!.tr;
      const shown = q.options.findIndex((o: { tr: string }) => o.tr === correct);
      const option = wrongFirst && step === 0 ? (shown + 1) % q.options.length : shown;
      const last = await api('POST', `/campaigns/${campaignId}/answers`, token, { questionId: q.id, option, idemKey: `k-${step}-${Math.random().toString(36).slice(2)}` });
      if ((wrongFirst && step === 0) || last.json().finished || last.statusCode !== 200) return last;
    }
  }

  return { api, newUser, participant, createAndPublish, play };
}
