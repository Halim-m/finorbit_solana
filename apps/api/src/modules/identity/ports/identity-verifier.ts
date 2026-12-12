import type { Provider, VerifiedIdentity } from '../domain/user.js';

export interface IdentityVerifier {
  /** Throws DomainError('unauthenticated', 'invalid_identity_token') for anything that does not check out. */
  verify(provider: Exclude<Provider, 'dev' | 'admin'>, idToken: string, nonce?: string): Promise<VerifiedIdentity>;
}

export const IDENTITY_VERIFIER = Symbol('IdentityVerifier');
