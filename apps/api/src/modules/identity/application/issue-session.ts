import { Inject, Injectable } from '@nestjs/common';
import type { TokenPair } from '@finscope/contracts';
import { ENV, type Env } from '../../../shared/config/env.js';
import { CLOCK, type Clock } from '../../../shared/kernel/clock.js';
import {
  REFRESH_TOKEN_REPOSITORY,
  type RefreshTokenRepository,
} from '../ports/refresh-token-repository.js';
import {
  ACCESS_TOKEN_SIGNER,
  REFRESH_TOKEN_CODEC,
  type AccessTokenSigner,
  type RefreshTokenCodec,
} from '../ports/token-services.js';

/** What a sign-in or refresh produces: the refresh token is always there (the HTTP layer may move it to a cookie). */
export type IssuedSession = TokenPair & { refreshToken: string };

/** Mints an access token and stores a fresh refresh token (starting a new family unless one is given). */
@Injectable()
export class IssueSession {
  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(ACCESS_TOKEN_SIGNER) private readonly signer: AccessTokenSigner,
    @Inject(REFRESH_TOKEN_CODEC) private readonly codec: RefreshTokenCodec,
    @Inject(REFRESH_TOKEN_REPOSITORY) private readonly refreshTokens: RefreshTokenRepository,
  ) {}

  async execute(userId: number, familyId: string = crypto.randomUUID()): Promise<IssuedSession> {
    const refreshToken = this.codec.generate();
    const expiresAt = new Date(this.clock.now().getTime() + this.env.REFRESH_TTL_DAYS * 86_400_000);
    await this.refreshTokens.insert({
      userId,
      tokenHash: this.codec.hash(refreshToken),
      familyId,
      expiresAt,
    });
    return {
      accessToken: await this.signer.sign(userId),
      refreshToken,
      tokenType: 'bearer',
      expiresIn: this.env.ACCESS_TTL_SECONDS,
    };
  }
}
