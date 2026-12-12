import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../../shared/kernel/clock.js';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import { TRANSACTOR, type Transactor } from '../../../shared/kernel/transactor.js';
import { REFRESH_GRACE_MS } from '../domain/user.js';
import {
  REFRESH_TOKEN_REPOSITORY,
  type RefreshTokenRepository,
} from '../ports/refresh-token-repository.js';
import { REFRESH_TOKEN_CODEC, type RefreshTokenCodec } from '../ports/token-services.js';
import { USER_REPOSITORY, type UserRepository } from '../ports/user-repository.js';
import { IssueSession, type IssuedSession } from './issue-session.js';

const invalid = () => new DomainError('unauthenticated', 'invalid_refresh_token');

@Injectable()
export class RefreshSession {
  constructor(
    @Inject(REFRESH_TOKEN_REPOSITORY) private readonly refreshTokens: RefreshTokenRepository,
    @Inject(REFRESH_TOKEN_CODEC) private readonly codec: RefreshTokenCodec,
    @Inject(USER_REPOSITORY) private readonly users: UserRepository,
    @Inject(TRANSACTOR) private readonly transactor: Transactor,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly issueSession: IssueSession,
  ) {}

  async execute(rawToken: string): Promise<IssuedSession> {
    // the revocation of a replayed family must survive the error below, so it commits on its own
    const outcome = await this.transactor.run(() => this.rotate(rawToken));
    if (outcome === 'replayed') throw invalid();
    return outcome;
  }

  private async rotate(rawToken: string): Promise<IssuedSession | 'replayed'> {
    const now = this.clock.now();
    const stored = await this.refreshTokens.findByHashForUpdate(this.codec.hash(rawToken));
    if (!stored || stored.revokedAt || stored.expiresAt <= now) throw invalid();

    if (stored.rotatedAt) {
      // presented again after it was replaced. Once, within the grace window, is two tabs refreshing at the same
      // moment; later, or a second time, it is a copy in someone else's hands: the whole family goes
      if (stored.graceUsedAt || now.getTime() - stored.rotatedAt.getTime() > REFRESH_GRACE_MS) {
        await this.refreshTokens.revokeFamily(stored.familyId, now);
        return 'replayed';
      }
      await this.refreshTokens.markGraceUsed(stored.id, now);
    } else {
      await this.refreshTokens.markRotated(stored.id, now);
    }

    const user = await this.users.findById(stored.userId);
    if (!user || user.status !== 'active') throw invalid();
    return this.issueSession.execute(stored.userId, stored.familyId);
  }
}
