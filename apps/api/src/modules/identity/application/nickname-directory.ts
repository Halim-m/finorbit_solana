import { Inject, Injectable } from '@nestjs/common';
import { USER_REPOSITORY, type UserRepository } from '../ports/user-repository.js';

/** What other modules may know about a person's public name: only the nickname they chose. */
@Injectable()
export class NicknameDirectory {
  constructor(@Inject(USER_REPOSITORY) private readonly users: UserRepository) {}

  nicknamesOf(userIds: number[]): Promise<Map<number, string>> {
    return this.users.nicknamesOf(userIds);
  }
}
