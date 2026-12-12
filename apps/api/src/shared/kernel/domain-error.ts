export type ErrorKind =
  | 'invalid'
  | 'unauthenticated'
  | 'forbidden'
  | 'not_found'
  | 'conflict'
  | 'rate_limited'
  | 'unavailable';

/** A failure the caller can act on. `code` is the stable string clients map to their own text. */
export class DomainError extends Error {
  constructor(
    readonly kind: ErrorKind,
    readonly code: string,
    readonly details?: unknown,
  ) {
    super(code);
    this.name = 'DomainError';
  }
}
