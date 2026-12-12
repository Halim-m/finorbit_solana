import { DAY_MS, EMAIL_CODE_WINDOW_MS, EMAIL_CODES_PER_WINDOW, EMAIL_FAILURES_PER_DAY } from './email-code.js';

/** How long until this address may ask for another code (0 = now), given when its recent codes were made. */
export function waitForNextCode(recent: Date[], now: Date): number {
  if (recent.length < EMAIL_CODES_PER_WINDOW) return 0;
  const frees = recent[recent.length - EMAIL_CODES_PER_WINDOW]!.getTime() + EMAIL_CODE_WINDOW_MS;
  return Math.max(0, frees - now.getTime());
}

/** How long this address stays shut after too many wrong guesses in a day (0 = not shut). */
export function waitAfterFailures(failures: { count: number; oldest: Date | null }, now: Date): number {
  if (failures.count < EMAIL_FAILURES_PER_DAY || !failures.oldest) return 0;
  return Math.max(1000, failures.oldest.getTime() + DAY_MS - now.getTime());
}
