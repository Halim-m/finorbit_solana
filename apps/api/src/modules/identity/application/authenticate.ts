import { Inject, Injectable } from '@nestjs/common';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import { ACCESS_TOKEN_SIGNER, type AccessTokenSigner } from '../ports/token-services.js';
import { USER_REPOSITORY, type UserRepository } from '../ports/user-repository.js';

export interface AuthUser {
  id: number;
  locale: 'tr' | 'en';
  onboarded: boolean;
}

/** Turns a bearer token into the account behind it, refusing deleted and banned accounts. */
@Injectable()
export class Authenticate {
  constructor(
    @Inject(ACCESS_TOKEN_SIGNER) private readonly signer: AccessTokenSigner,
    @Inject(USER_REPOSITORY) private readonly users: UserRepository,
  ) {}

  async execute(token: string): Promise<AuthUser> {
    const userId = await this.signer.verify(token);
    const user = await this.users.findById(userId);
    if (!user || user.status === 'deleted' || user.status === 'merged') throw new DomainError('unauthenticated', 'invalid_token');
    if (user.status !== 'active') throw new DomainError('forbidden', 'account_banned');
    return { id: user.id, locale: user.locale, onboarded: user.onboardedAt !== null };
  }
}
