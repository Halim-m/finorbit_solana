import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { CAPTCHA_VERIFIER, type CaptchaVerifier } from '../src/shared/kernel/captcha.js';
import { loadEnv } from '../src/shared/config/env.js';
import { MAILER } from '../src/shared/kernel/mailer.js';
import type { ConsoleMailer } from '../src/shared/mail/console-mailer.js';
import { buildApp } from './support.js';
import { newWallet } from './wallet.js';

// stands in for Cloudflare: "pass" passes, anything else fails, nothing is "missing"
const verifier: CaptchaVerifier = { verify: async (token) => (!token ? 'missing' : token === 'pass' ? 'ok' : 'failed') };
let app: NestFastifyApplication;
beforeAll(async () => {
  app = await buildApp(inject('databaseUrl'), {}, [[CAPTCHA_VERIFIER, verifier]]);
});
afterAll(() => app.close());

let n = 0;
const post = (url: string, payload: object) =>
  app.inject({ method: 'POST', url, payload, headers: { 'x-forwarded-for': `6.6.6.6, 5.5.5.${++n}` } });

describe('sign-in challenge', () => {
  it('is required for email codes and wallet nonces: none is captcha_required, a bad one captcha_failed', async () => {
    const address = newWallet().address;
    for (const [url, body] of [['/auth/email/request', { email: 'cap@example.com' }], ['/auth/siwe/nonce', { address }]] as const) {
      const none = await post(url, body);
      expect(none.statusCode, url).toBe(422);
      expect(none.json()).toEqual({ code: 'captcha_required' });
      expect((await post(url, { ...body, captchaToken: 'nope' })).json()).toEqual({ code: 'captcha_failed' });
      expect((await post(url, { ...body, captchaToken: 'pass' })).statusCode, url).toBe(200);
    }
  });

  it('is required for linking an email too, which mails the same codes', async () => {
    const mailer = app.get<ConsoleMailer>(MAILER, { strict: false });
    await post('/auth/email/request', { email: 'linker@example.com', captchaToken: 'pass' });
    const code = /(\d{6})/.exec(mailer.sent.at(-1)!.text)![1]!;
    const { accessToken } = (await post('/auth/email/verify', { email: 'linker@example.com', code })).json();
    const link = (payload: object) => app.inject({
      method: 'POST', url: '/me/email/request', payload,
      headers: { authorization: `Bearer ${accessToken}`, 'x-forwarded-for': `6.6.6.6, 5.5.6.${++n}` },
    });
    expect((await link({ email: 'second@example.com' })).json()).toEqual({ code: 'captcha_required' });
    expect((await link({ email: 'second@example.com', captchaToken: 'pass' })).statusCode).toBe(200);
  });

  it('cannot be switched off in production', () => {
    const base = { APP_ENV: 'production', DATABASE_URL: 'postgres://x', APP_JWT_SECRET: 'x'.repeat(40), MAIL_USER: 'a@b.c', MAIL_PASSWORD: 'p'.repeat(12) };
    expect(() => loadEnv(base)).toThrow(/TURNSTILE_SECRET/);
    expect(() => loadEnv({ ...base, TURNSTILE_SECRET: 's'.repeat(20) })).not.toThrow();
  });
});
