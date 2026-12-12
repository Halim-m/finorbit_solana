import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import type { ProfileSummaryResponse, PutProfileSummariesBody } from '@finscope/contracts';
import { EVENT_BUS, type EventBus } from '../../../shared/kernel/events.js';
import { PROFILE_REPOSITORY, type ProfileRepository } from '../ports/profile-repository.js';

@Injectable()
export class ProfileService implements OnModuleInit {
  constructor(
    @Inject(PROFILE_REPOSITORY) private readonly repo: ProfileRepository,
    @Inject(EVENT_BUS) private readonly events: EventBus,
  ) {}

  onModuleInit(): void {
    this.events.on('account.deleted', ({ userId }) => this.repo.deleteForUser(userId));
    // the nightly job rebuilds the keeper's summary from all of its wallets
    this.events.on('account.merged', ({ fromUserId }) => this.repo.deleteForUser(fromUserId));
    // the summary counted that wallet; it goes now, and the nightly job rebuilds it from the wallets left
    this.events.on('wallet.unlinked', ({ userId }) => this.repo.deleteForUser(userId));
  }

  async mine(userId: number): Promise<ProfileSummaryResponse> {
    return { summary: await this.repo.get(userId) };
  }

  put(body: PutProfileSummariesBody): Promise<void> {
    return this.repo.upsertMany(body.items);
  }
}
