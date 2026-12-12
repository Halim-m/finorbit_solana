import { createHash, randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { SignJWT, jwtVerify } from 'jose';
import { ENV, type Env } from '../../../shared/config/env.js';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import type { AccessTokenSigner, RefreshTokenCodec } from '../ports/token-services.js';

const ISSUER = 'finscope';
const AUDIENCE = 'finscope-app';

@Injectable()
export class JoseAccessTokenSigner implements AccessTokenSigner {
  private readonly key: Uint8Array;

  constructor(@Inject(ENV) private readonly env: Env) {
    this.key = new TextEncoder().encode(env.APP_JWT_SECRET);
  }

  sign(userId: number): Promise<string> {
    return new SignJWT({ typ: 'access' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(String(userId))
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setIssuedAt()
      .setExpirationTime(`${this.env.ACCESS_TTL_SECONDS}s`)
      .sign(this.key);
  }

  async verify(token: string): Promise<number> {
    try {
      const { payload } = await jwtVerify(token, this.key, {
        algorithms: ['HS256'],
        issuer: ISSUER,
        audience: AUDIENCE,
        requiredClaims: ['exp', 'sub'],
      });
      const id = Number(payload.sub);
      if (payload.typ !== 'access' || !Number.isSafeInteger(id)) throw new Error('not an access token');
      return id;
    } catch {
      throw new DomainError('unauthenticated', 'invalid_token');
    }
  }
}

/** Opaque 256-bit tokens; only their SHA-256 is stored, so a database leak yields nothing usable. */
@Injectable()
export class RandomRefreshTokenCodec implements RefreshTokenCodec {
  generate(): string {
    return randomBytes(32).toString('base64url');
  }

  hash(raw: string): string {
    return createHash('sha256').update(raw).digest('hex');
  }
}
