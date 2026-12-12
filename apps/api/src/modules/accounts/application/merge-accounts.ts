import { Inject, Injectable } from '@nestjs/common';
import type { MergeBody, Profile } from '@finscope/contracts';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import { EVENT_BUS, type EventBus } from '../../../shared/kernel/events.js';
import { TRANSACTOR, type Transactor } from '../../../shared/kernel/transactor.js';
import { AccountMergeSupport, GetProfile } from '../../identity/index.js';
import { WalletOwnership } from '../../wallets/index.js';

/**
 * Two accounts of one person become the caller's. Everything moves in one transaction: if any module refuses
 * (both accounts played the same campaign), nothing moves.
 */
@Injectable()
export class MergeAccounts {
  constructor(
    private readonly identity: AccountMergeSupport,
    private readonly wallets: WalletOwnership,
    private readonly profile: GetProfile,
    @Inject(TRANSACTOR) private readonly transactor: Transactor,
    @Inject(EVENT_BUS) private readonly events: EventBus,
  ) {}

  async execute(callerId: number, body: MergeBody): Promise<Profile> {
    let other: number | null;
    if (body.method === 'email') {
      other = await this.identity.emailOwner(body.email, body.code);
    } else {
      other = await this.wallets.proveOwner(callerId, body.nonce, body.signature);
      // a wallet alone may only bring in an account that never had anything stronger than that wallet
      if (other !== null && other !== callerId && !(await this.identity.isWalletOnly(other))) throw new DomainError('conflict', 'merge_needs_email');
    }
    if (other === null) throw new DomainError('not_found', 'merge_not_found');
    if (other === callerId) throw new DomainError('invalid', 'merge_self');
    if (!(await this.identity.isActive(other))) throw new DomainError('forbidden', 'merge_not_allowed');

    await this.transactor.run(async () => {
      await this.identity.absorb(other, callerId);
      await this.events.emit('account.merged', { fromUserId: other, intoUserId: callerId });
    });
    return this.profile.execute(callerId);
  }
}
