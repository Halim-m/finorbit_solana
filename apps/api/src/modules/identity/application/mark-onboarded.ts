import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { CLOCK, type Clock } from '../../../shared/kernel/clock.js';
import { EVENT_BUS, type EventBus } from '../../../shared/kernel/events.js';
import { USER_REPOSITORY, type UserRepository } from '../ports/user-repository.js';

/** Solving the intro campaign activates the account: the quiz module announces it, identity records it. */
@Injectable()
export class MarkOnboarded implements OnModuleInit {
  constructor(
    @Inject(USER_REPOSITORY) private readonly users: UserRepository,
    @Inject(EVENT_BUS) private readonly events: EventBus,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  onModuleInit(): void {
    this.events.on('onboarding.completed', ({ userId }) => this.users.markOnboarded(userId, this.clock.now()));
  }
}
