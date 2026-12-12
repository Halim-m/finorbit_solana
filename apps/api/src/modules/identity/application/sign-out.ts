import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../../shared/kernel/clock.js';
import {
  REFRESH_TOKEN_REPOSITORY,
  type RefreshTokenRepository,
} from '../ports/refresh-token-repository.js';
import { REFRESH_TOKEN_CODEC, type RefreshTokenCodec } from '../ports/token-services.js';

@Injectable()
export class SignOut {
  constructor(
    @Inject(REFRESH_TOKEN_REPOSITORY) private readonly refreshTokens: RefreshTokenRepository,
    @Inject(REFRESH_TOKEN_CODEC) private readonly codec: RefreshTokenCodec,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** Idempotent: an unknown or already revoked token is not an error. */
  async execute(rawToken: string): Promise<void> {
    const stored = await this.refreshTokens.findByHashForUpdate(this.codec.hash(rawToken));
    if (stored) await this.refreshTokens.revokeFamily(stored.familyId, this.clock.now());
  }
}
