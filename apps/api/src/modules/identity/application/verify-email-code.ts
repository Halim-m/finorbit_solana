import { Inject, Injectable } from '@nestjs/common';
import type { SessionResponse } from '@finscope/contracts';
import { ENV, type Env } from '../../../shared/config/env.js';
import { CLOCK, type Clock } from '../../../shared/kernel/clock.js';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import { TRANSACTOR, type Transactor } from '../../../shared/kernel/transactor.js';
import { DAY_MS, EMAIL_CODE_MAX_ATTEMPTS, EMAIL_CODE_WINDOW_MS, hashCode, normalizeEmail, sameHash } from '../domain/email-code.js';
import { waitAfterFailures, waitForNextCode } from '../domain/email-limits.js';
import { EMAIL_CODE_REPOSITORY, type EmailCodeRepository } from '../ports/email-code-repository.js';
import { SignIn } from './sign-in.js';

/** Trades the emailed code for a session. The address was just proven, so it links to a legacy account like a Google email does. */
@Injectable()
export class VerifyEmailCode {
  constructor(
    @Inject(EMAIL_CODE_REPOSITORY) private readonly codes: EmailCodeRepository,
    @Inject(TRANSACTOR) private readonly transactor: Transactor,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(ENV) private readonly env: Env,
    private readonly signIn: SignIn,
  ) {}

  async execute(rawEmail: string, code: string): Promise<SessionResponse> {
    const email = normalizeEmail(rawEmail);
    if (!(await this.consume(email, code))) throw new DomainError('invalid', 'invalid_code');
    return this.signIn.signInWith({ provider: 'email', subject: email, email, emailVerified: true, name: null });
  }

  /**
   * True once for a right, unexpired code; false for a wrong or stale one. Throws `too_many_attempts` (429, with when to
   * come back) when the code just used up its tries or the address took too many wrong guesses today. A wrong guess
   * still counts, so the check commits before anything is thrown.
   */
  async consume(email: string, code: string): Promise<boolean> {
    const verdict = await this.transactor.run(() => this.check(email, code));
    if (typeof verdict === 'number') throw new DomainError('rate_limited', 'too_many_attempts', { retryAfterMs: verdict });
    return verdict;
  }

  /** true / false, or how long to wait (ms) once guessing is shut for this address. */
  private async check(email: string, code: string): Promise<boolean | number> {
    const now = this.clock.now();
    const shut = waitAfterFailures(await this.codes.failuresSince(email, new Date(now.getTime() - DAY_MS)), now);
    if (shut > 0) return shut;
    const stored = await this.codes.latestOpenForUpdate(email);
    if (!stored || stored.expiresAt <= now) return false;
    // a code out of tries is dead even for the right answer; a new code may be asked for when the window allows
    const nextCode = async () => Math.max(1000, waitForNextCode(await this.codes.createdSince(email, new Date(now.getTime() - EMAIL_CODE_WINDOW_MS)), now));
    if (stored.attempts >= EMAIL_CODE_MAX_ATTEMPTS) return nextCode();
    if (!sameHash(stored.codeHash, hashCode(this.env.APP_JWT_SECRET, email, code))) {
      await this.codes.addAttempt(stored.id);
      if (stored.attempts + 1 >= EMAIL_CODE_MAX_ATTEMPTS) return nextCode();
      return false;
    }
    await this.codes.markUsed(stored.id, now);
    return true;
  }
}
