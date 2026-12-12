import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import type { AdminSupportList, SupportBody, SupportItem, SupportList, SupportReplyBody } from '@finscope/contracts';
import { CLOCK, type Clock } from '../../../shared/kernel/clock.js';
import { EVENT_BUS, type EventBus } from '../../../shared/kernel/events.js';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import { TRANSACTOR, type Transactor } from '../../../shared/kernel/transactor.js';
import { Notifier } from '../../notifications/index.js';
import { SUPPORT_REPOSITORY, type SupportRepository } from '../ports/support-repository.js';

const DAILY_LIMIT = 5;

const STATUS_TEXT = {
  open: null,
  reviewing: { tr: 'İncelemeye alındı', en: 'Under review' },
  resolved: { tr: 'Çözüldü', en: 'Resolved' },
  rejected: { tr: 'Reddedildi', en: 'Declined' },
} as const;

@Injectable()
export class SupportService implements OnModuleInit {
  constructor(
    @Inject(SUPPORT_REPOSITORY) private readonly repo: SupportRepository,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(TRANSACTOR) private readonly transactor: Transactor,
    private readonly notifier: Notifier,
    @Inject(EVENT_BUS) private readonly events: EventBus,
  ) {}

  onModuleInit(): void {
    this.events.on('account.deleted', ({ userId }) => this.repo.deleteForUser(userId));
    this.events.on('account.merged', ({ fromUserId, intoUserId }) => this.repo.moveAccount(fromUserId, intoUserId));
  }

  async create(userId: number, body: SupportBody): Promise<SupportItem> {
    if (body.kind === 'data_correction' && !body.token?.trim()) throw new DomainError('invalid', 'token_required');
    const since = new Date(this.clock.now().getTime() - 24 * 3600_000);
    if ((await this.repo.countSince(userId, since)) >= DAILY_LIMIT) throw new DomainError('rate_limited', 'support_daily_limit');
    return this.repo.create(userId, body);
  }

  async mine(userId: number): Promise<SupportList> {
    return { requests: await this.repo.listForUser(userId) };
  }

  async adminList(status: string | undefined): Promise<AdminSupportList> {
    return { requests: await this.repo.adminList(status) };
  }

  /** Sets the status and the team's reply, and tells the person in the same transaction. */
  async answer(id: number, body: SupportReplyBody): Promise<SupportItem> {
    const found = await this.repo.find(id);
    if (!found) throw new DomainError('not_found', 'support_request_not_found');
    return this.transactor.run(async () => {
      const item = await this.repo.answer(id, body.status, body.reply?.trim() || null);
      const label = STATUS_TEXT[body.status];
      if (label || item.reply) {
        const reply = item.reply;
        await this.notifier.send({
          userId: found.userId,
          kind: 'support_reply',
          title: { tr: 'İsteğin yanıtlandı', en: 'Your request was answered' },
          body: { tr: reply ?? label?.tr ?? '', en: reply ?? label?.en ?? '' },
          link: '/support/',
        });
      }
      return item;
    });
  }
}
