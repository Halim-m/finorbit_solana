import { describe, expect, it } from 'vitest';
import { TurnstileVerifier } from './turnstile-verifier.js';

const reply = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
const SECRET = 's'.repeat(12);
const HOSTS = ['finorbit.app'];

describe('TurnstileVerifier', () => {
  it('needs a token, and passes only what Cloudflare accepts for our own host', async () => {
    const ok = reply(200, { success: true, hostname: 'finorbit.app' });
    expect(await new TurnstileVerifier(SECRET, HOSTS, ok).verify(undefined, '1.1.1.1')).toBe('missing');
    expect(await new TurnstileVerifier(SECRET, HOSTS, ok).verify('tok', '1.1.1.1')).toBe('ok');
    expect(await new TurnstileVerifier(SECRET, HOSTS, reply(200, { success: false })).verify('tok', '1.1.1.1')).toBe('failed');
    // a token solved on someone else's page with our site key is refused
    expect(await new TurnstileVerifier(SECRET, HOSTS, reply(200, { success: true, hostname: 'evil.example' })).verify('tok', '1.1.1.1')).toBe('failed');
  });

  it('fails closed when Cloudflare cannot be asked', async () => {
    expect(await new TurnstileVerifier(SECRET, HOSTS, reply(503, {})).verify('tok', '1.1.1.1')).toBe('failed');
    const broken = (async () => { throw new Error('network'); }) as unknown as typeof fetch;
    expect(await new TurnstileVerifier(SECRET, HOSTS, broken).verify('tok', '1.1.1.1')).toBe('failed');
  });
});
