import { Inject, Injectable } from '@nestjs/common';
import type { Profile } from '@finscope/contracts';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import { TRANSACTOR, type Transactor } from '../../../shared/kernel/transactor.js';
import { normalizeEmail } from '../domain/email-code.js';
import { USER_REPOSITORY, type UserRepository } from '../ports/user-repository.js';
import { GetProfile } from './get-profile.js';
import { VerifyEmailCode } from './verify-email-code.js';

/**
 * Adds a proven email to the signed-in account, so someone who came in with a wallet can also sign in by email.
 * An email that already belongs to another account is refused; merging two accounts is not done automatically.
 */
@Injectable()
export class LinkEmail {
  constructor(
    @Inject(USER_REPOSITORY) private readonly users: UserRepository,
    @Inject(TRANSACTOR) private readonly transactor: Transactor,
    private readonly codes: VerifyEmailCode,
    private readonly getProfile: GetProfile,
  ) {}

  async execute(userId: number, rawEmail: string, code: string): Promise<Profile> {
    const email = normalizeEmail(rawEmail);
    if (!(await this.codes.consume(email, code))) throw new DomainError('invalid', 'invalid_code');
    await this.transactor.run(async () => {
      const holder = await this.users.findByIdentity('email', email);
      const legacy = await this.users.findLegacyByEmail(email);
      if ((holder && holder.id !== userId) || (legacy && legacy.id !== userId)) throw new DomainError('conflict', 'email_taken');
      if (!holder) await this.users.addIdentity(userId, { provider: 'email', subject: email, email, emailVerified: true, name: null });
      await this.users.claimExternalId(userId, email);
    });
    return this.getProfile.execute(userId);
  }
}
