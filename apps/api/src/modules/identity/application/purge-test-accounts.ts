import { Inject, Injectable } from '@nestjs/common';
import { USER_REPOSITORY, type UserRepository } from '../ports/user-repository.js';
import { DeleteAccount } from './delete-account.js';

/**
 * Removes the accounts the smoke test opened on a shared server, the same way a person deleting their account does:
 * every module erases what it holds about them. A dry run only counts. Real people are never touched: only
 * smoke-<run>-<n>@example.com, an address no one can receive mail at.
 */
@Injectable()
export class PurgeTestAccounts {
  constructor(
    @Inject(USER_REPOSITORY) private readonly users: UserRepository,
    private readonly deleteAccount: DeleteAccount,
  ) {}

  async execute(dryRun: boolean): Promise<{ found: number; deleted: number }> {
    const ids = await this.users.smokeTestAccounts();
    if (dryRun) return { found: ids.length, deleted: 0 };
    let deleted = 0;
    for (const id of ids) {
      await this.deleteAccount.execute(id);
      deleted += 1;
    }
    return { found: ids.length, deleted };
  }
}
