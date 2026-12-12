import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { EVENT_BUS, type EventBus } from '../../../shared/kernel/events.js';
import { PARTICIPATION_REPOSITORY, type ParticipationRepository } from '../ports/participation-repository.js';

/** Merging accounts carries the campaigns played; it is refused when both accounts played the same one. */
@Injectable()
export class MergeParticipations implements OnModuleInit {
  constructor(
    @Inject(PARTICIPATION_REPOSITORY) private readonly participations: ParticipationRepository,
    @Inject(EVENT_BUS) private readonly events: EventBus,
  ) {}

  onModuleInit(): void {
    this.events.on('account.merged', ({ fromUserId, intoUserId }) => this.participations.moveAccount(fromUserId, intoUserId));
  }
}
