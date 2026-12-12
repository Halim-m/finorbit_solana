import { Inject, Injectable } from '@nestjs/common';
import type { Profile } from '@finscope/contracts';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import { nicknameFor } from '../domain/nickname.js';
import type { Locale } from '../domain/user.js';
import { USER_REPOSITORY, type UserRepository } from '../ports/user-repository.js';
import { GetProfile } from './get-profile.js';

@Injectable()
export class UpdateProfile {
  constructor(
    @Inject(USER_REPOSITORY) private readonly users: UserRepository,
    private readonly getProfile: GetProfile,
  ) {}

  async execute(userId: number, changes: { locale?: Locale | undefined; nickname?: string | null | undefined }): Promise<Profile> {
    if (changes.locale) await this.users.setLocale(userId, changes.locale);
    if (changes.nickname !== undefined) {
      // clearing it brings back the account's default name
      const nickname = nicknameFor(userId, changes.nickname);
      if (nickname === null) throw new DomainError('invalid', 'invalid_nickname');
      await this.users.setNickname(userId, nickname);
    }
    return this.getProfile.execute(userId);
  }
}
