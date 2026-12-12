import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { EVENT_BUS, type EventBus } from '../../../shared/kernel/events.js';
import { WALLET_REPOSITORY, type WalletRepository } from '../ports/wallet-repository.js';

/** When an account is deleted, its wallets become free for someone else to prove. */
@Injectable()
export class EraseWalletData implements OnModuleInit {
  constructor(
    @Inject(WALLET_REPOSITORY) private readonly wallets: WalletRepository,
    @Inject(EVENT_BUS) private readonly events: EventBus,
  ) {}

  onModuleInit(): void {
    this.events.on('account.deleted', ({ userId }) => this.wallets.deleteAllForUser(userId));
    this.events.on('account.merged', ({ fromUserId, intoUserId }) => this.wallets.moveAccount(fromUserId, intoUserId));
  }
}
