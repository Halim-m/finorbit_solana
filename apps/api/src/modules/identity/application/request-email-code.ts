import { Inject, Injectable } from '@nestjs/common';
import { ENV, type Env } from '../../../shared/config/env.js';
import { CLOCK, type Clock } from '../../../shared/kernel/clock.js';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import { MAILER, type Mailer } from '../../../shared/kernel/mailer.js';
import { DAY_MS, EMAIL_CODE_TTL_MS, EMAIL_CODE_WINDOW_MS, hashCode, newCode, normalizeEmail } from '../domain/email-code.js';
import { waitAfterFailures, waitForNextCode } from '../domain/email-limits.js';
import { EMAIL_CODE_REPOSITORY, type EmailCodeRepository } from '../ports/email-code-repository.js';

/** Sends a sign-in code. The answer is the same whether or not the address has an account. */
@Injectable()
export class RequestEmailCode {
  constructor(
    @Inject(EMAIL_CODE_REPOSITORY) private readonly codes: EmailCodeRepository,
    @Inject(MAILER) private readonly mailer: Mailer,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async execute(rawEmail: string, locale: 'tr' | 'en' = 'tr'): Promise<void> {
    const email = normalizeEmail(rawEmail);
    const now = this.clock.now();
    const shut = waitAfterFailures(await this.codes.failuresSince(email, new Date(now.getTime() - DAY_MS)), now);
    if (shut > 0) throw new DomainError('rate_limited', 'too_many_attempts', { retryAfterMs: shut });
    const wait = waitForNextCode(await this.codes.createdSince(email, new Date(now.getTime() - EMAIL_CODE_WINDOW_MS)), now);
    if (wait > 0) throw new DomainError('rate_limited', 'too_many_codes', { retryAfterMs: wait });

    const code = newCode();
    await this.codes.insert({
      email,
      codeHash: hashCode(this.env.APP_JWT_SECRET, email, code),
      expiresAt: new Date(now.getTime() + EMAIL_CODE_TTL_MS),
    });
    try {
      await this.sendCode(email, code, locale);
    } catch (error) {
      if (error instanceof DomainError) throw error;
      throw new DomainError('unavailable', 'email_send_failed');
    }
  }

  private sendCode(email: string, code: string, locale: 'tr' | 'en') {
    return this.mailer.send(
      locale === 'en'
        ? { to: email, subject: `Your Finorbit code: ${code}`, text: `Your Finorbit sign-in code is ${code}.\n\nIt works for 10 minutes. If you did not ask for it, ignore this email.` }
        : { to: email, subject: `Finorbit giriş kodun: ${code}`, text: `Finorbit giriş kodun: ${code}\n\n10 dakika geçerli. Bunu sen istemediysen bu e-postayı yok say.` },
    );
  }
}
