import { Inject, Injectable } from '@nestjs/common';
import type { Profile } from '@finscope/contracts';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import { USER_REPOSITORY, type UserRepository } from '../ports/user-repository.js';

@Injectable()
export class GetProfile {
  constructor(@Inject(USER_REPOSITORY) private readonly users: UserRepository) {}

  /** Addresses a provider vouched for (lowercase); the admin allowlist is matched against these only. */
  async verifiedEmails(userId: number): Promise<string[]> {
    return (await this.users.identitiesOf(userId)).filter((i) => i.emailVerified && i.email).map((i) => i.email!.toLowerCase());
  }

  async execute(userId: number): Promise<Profile> {
    const user = await this.users.findById(userId);
    if (!user) throw new DomainError('unauthenticated', 'invalid_token');
    const identities = await this.users.identitiesOf(userId);
    return {
      id: user.id,
      name: user.name,
      nickname: user.nickname,
      email: identities.find((i) => i.email)?.email ?? null,
      providers: [...new Set(identities.map((i) => i.provider))].sort(),
      locale: user.locale,
      onboarded: user.onboardedAt !== null,
    };
  }
}
