import { DomainError } from './domain-error.js';

/**
 * Tells a person from a script. `token` is what the browser's challenge widget produced.
 * 'missing': no token was sent (and one is required); 'failed': the token did not pass or could not be checked.
 */
export interface CaptchaVerifier {
  verify(token: string | undefined, ip: string): Promise<'ok' | 'missing' | 'failed'>;
}

export const CAPTCHA_VERIFIER = Symbol('CaptchaVerifier');

/** Throws unless the challenge passed: `captcha_required` when no token came, `captcha_failed` otherwise. */
export async function requireCaptcha(verifier: CaptchaVerifier, token: string | undefined, ip: string): Promise<void> {
  const verdict = await verifier.verify(token, ip);
  if (verdict === 'missing') throw new DomainError('invalid', 'captcha_required');
  if (verdict === 'failed') throw new DomainError('invalid', 'captcha_failed');
}
