import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../../shared/kernel/clock.js';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import { normalizeEmail } from '../domain/email-code.js';
import { REFRESH_TOKEN_REPOSITORY, type RefreshTokenRepository } from '../ports/refresh-token-repository.js';
import { USER_REPOSITORY, type UserRepository } from '../ports/user-repository.js';
import { VerifyEmailCode } from './verify-email-code.js';

/** What merging needs from identity: who owns an email (proved by its code), and moving the account itself. */
@Injectable()
export class AccountMergeSupport {
  constructor(
    @Inject(USER_REPOSITORY) private readonly users: UserRepository,
    @Inject(REFRESH_TOKEN_REPOSITORY) private readonly refreshTokens: RefreshTokenRepository,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly codes: VerifyEmailCode,
  ) {}

  /** Spends the code; the account that holds the email (signed up with it, or a legacy row), if any. */
  async emailOwner(rawEmail: string, code: string): Promise<number | null> {
    const email = normalizeEmail(rawEmail);
    if (!(await this.codes.consume(email, code))) throw new DomainError('invalid', 'invalid_code');
    const holder = (await this.users.findByIdentity('email', email)) ?? (await this.users.findLegacyByEmail(email));
    return holder?.id ?? null;
  }

  async isActive(userId: number): Promise<boolean> {
    return (await this.users.findById(userId))?.status === 'active';
  }

  isWalletOnly(userId: number): Promise<boolean> {
    return this.users.isWalletOnly(userId);
  }

  /** Run inside the merge transaction: the old account stops working everywhere at once. */
  async absorb(fromUserId: number, intoUserId: number): Promise<void> {
    await this.users.absorb(fromUserId, intoUserId);
    await this.refreshTokens.revokeAllForUser(fromUserId, this.clock.now());
  }
}
