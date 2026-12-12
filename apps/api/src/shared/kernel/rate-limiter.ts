export interface RateLimiter {
  /** Counts one call; false once `key` already made `limit` calls within `windowSeconds`. */
  hit(key: string, limit: number, windowSeconds: number): Promise<boolean>;
}

export const RATE_LIMITER = Symbol('RateLimiter');
/** Process-local: for the hot paths (playing a quiz) where a shared count would cost a database round trip per call. */
export const LOCAL_RATE_LIMITER = Symbol('LocalRateLimiter');
