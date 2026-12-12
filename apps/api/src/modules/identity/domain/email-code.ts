import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';

export const EMAIL_CODE_TTL_MS = 10 * 60_000;
export const EMAIL_CODE_MAX_ATTEMPTS = 5;
/** Codes one address may ask for per window; the limit is per address, so it says nothing about whether an account exists. */
export const EMAIL_CODES_PER_WINDOW = 3;
export const EMAIL_CODE_WINDOW_MS = 15 * 60_000;
/**
 * Wrong guesses one address may take in a day, over all its codes. Without it a patient script gets 5 guesses per code
 * forever; with it a day is at most 15 guesses out of a million. Someone locked out this way still has Google, Apple
 * and their wallet.
 */
export const EMAIL_FAILURES_PER_DAY = 15;
export const DAY_MS = 86_400_000;

export const normalizeEmail = (email: string) => email.trim().toLowerCase();

export const newCode = () => String(randomInt(0, 1_000_000)).padStart(6, '0');

export const hashCode = (secret: string, email: string, code: string) =>
  createHmac('sha256', secret).update(`${email}:${code}`).digest('hex');

export function sameHash(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
