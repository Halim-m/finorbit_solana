import { Inject, Injectable } from '@nestjs/common';
import { EVENT_BUS, type EventBus } from '../../../shared/kernel/events.js';
import { TRANSACTOR, type Transactor } from '../../../shared/kernel/transactor.js';
import {
  REFRESH_TOKEN_REPOSITORY,
  type RefreshTokenRepository,
} from '../ports/refresh-token-repository.js';
import { USER_REPOSITORY, type UserRepository } from '../ports/user-repository.js';

@Injectable()
export class DeleteAccount {
  constructor(
    @Inject(USER_REPOSITORY) private readonly users: UserRepository,
    @Inject(REFRESH_TOKEN_REPOSITORY) private readonly refreshTokens: RefreshTokenRepository,
    @Inject(TRANSACTOR) private readonly transactor: Transactor,
    @Inject(EVENT_BUS) private readonly events: EventBus,
  ) {}

  async execute(userId: number): Promise<void> {
    await this.transactor.run(async () => {
      await this.users.anonymise(userId);
      await this.refreshTokens.deleteForUser(userId);
    });
    // other modules erase what they hold about the person; safe to repeat if one of them fails
    await this.events.emit('account.deleted', { userId });
  }
}
