import type { CaptchaVerifier } from '../kernel/captcha.js';

/**
 * Cloudflare Turnstile, failing closed: a missing token, a token solved on a host that is not ours, an error answer or
 * Cloudflare being unreachable all refuse. Email-code and wallet sign-in wait; Google and Apple sign-in do not use it.
 */
export class TurnstileVerifier implements CaptchaVerifier {
  constructor(
    private readonly secret: string,
    private readonly hostnames: string[],
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async verify(token: string | undefined, ip: string): Promise<'ok' | 'missing' | 'failed'> {
    if (!token) return 'missing';
    try {
      const res = await this.fetchImpl('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ secret: this.secret, response: token, remoteip: ip }),
        signal: AbortSignal.timeout(4000),
      });
      if (!res.ok) return 'failed';
      const body = (await res.json()) as { success?: boolean; hostname?: string };
      if (body.success !== true) return 'failed';
      if (this.hostnames.length && !this.hostnames.includes((body.hostname ?? '').toLowerCase())) return 'failed';
      return 'ok';
    } catch {
      return 'failed';
    }
  }
}

/** Prototype/test without a secret: no challenge at all. Production refuses to start without TURNSTILE_SECRET. */
export const noCaptcha: CaptchaVerifier = { verify: async () => 'ok' };
