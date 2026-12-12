import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';
import { ENV, type Env } from '../../../shared/config/env.js';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import type { Provider, VerifiedIdentity } from '../domain/user.js';
import type { IdentityVerifier } from '../ports/identity-verifier.js';

interface ProviderConfig {
  jwks: string;
  issuers: string[];
}

type Verifiable = Extract<Provider, 'google' | 'apple'>;
const PROVIDERS: Record<Verifiable, ProviderConfig> = {
  google: {
    jwks: 'https://www.googleapis.com/oauth2/v3/certs',
    issuers: ['accounts.google.com', 'https://accounts.google.com'],
  },
  apple: { jwks: 'https://appleid.apple.com/auth/keys', issuers: ['https://appleid.apple.com'] },
};

export type KeyResolverFactory = (provider: Verifiable) => JWTVerifyGetKey;

export const remoteKeys: KeyResolverFactory = (() => {
  const cache = new Map<Verifiable, JWTVerifyGetKey>();
  return (provider) => {
    let keys = cache.get(provider);
    if (!keys) {
      keys = createRemoteJWKSet(new URL(PROVIDERS[provider].jwks), { cacheMaxAge: 3_600_000 });
      cache.set(provider, keys);
    }
    return keys;
  };
})();

export const KEY_RESOLVER = Symbol('KeyResolverFactory');

const invalid = () => new DomainError('unauthenticated', 'invalid_identity_token');
const csv = (value: string) => value.split(',').map((s) => s.trim()).filter(Boolean);

@Injectable()
export class JoseIdentityVerifier implements IdentityVerifier {
  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(KEY_RESOLVER) private readonly keys: KeyResolverFactory,
  ) {}

  async verify(provider: Verifiable, idToken: string, nonce?: string): Promise<VerifiedIdentity> {
    const audiences = csv(provider === 'google' ? this.env.GOOGLE_CLIENT_IDS : this.env.APPLE_AUDIENCES);
    if (audiences.length === 0) throw new DomainError('unavailable', `${provider}_not_configured`);

    let claims;
    try {
      ({ payload: claims } = await jwtVerify(idToken, this.keys(provider), {
        algorithms: ['RS256'],
        issuer: PROVIDERS[provider].issuers,
        audience: audiences,
        clockTolerance: 60,
        requiredClaims: ['exp', 'iat', 'sub'],
      }));
    } catch {
      throw invalid();
    }

    if (provider === 'apple') {
      // the app hashes a random nonce into the Apple request; a token minted for another request carries another hash
      const expected = createHash('sha256').update(nonce ?? '').digest('hex');
      if (!nonce || claims['nonce'] !== expected) throw invalid();
    }

    const email = typeof claims['email'] === 'string' ? claims['email'].trim().toLowerCase() : '';
    return {
      provider,
      subject: String(claims.sub),
      email: email || null,
      // Google sends a boolean, Apple the string "true"
      emailVerified: claims['email_verified'] === true || claims['email_verified'] === 'true',
      name: typeof claims['name'] === 'string' ? claims['name'] : null,
    };
  }
}
