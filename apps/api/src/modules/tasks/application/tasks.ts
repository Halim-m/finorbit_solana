import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { isSolanaAddress, toBaseUnits } from '@finscope/chain';
import type { AdminTask, AdminTaskList, TaskCheckSummary, TaskInput, TaskList, TaskPayoutList, TaskView } from '@finscope/contracts';
import { CLOCK, type Clock } from '../../../shared/kernel/clock.js';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import { EVENT_BUS, type EventBus } from '../../../shared/kernel/events.js';
import { Notifier } from '../../notifications/index.js';
import { BALANCE_READER, TASK_REPOSITORY, type BalanceReader, type ProgressRow, type TaskRepository, type TaskRow } from '../ports/task-ports.js';

const DAY = 86_400_000;
type Verdict = 'holding' | 'completed' | 'broken' | 'failed';

@Injectable()
export class Tasks implements OnModuleInit {
  constructor(
    @Inject(TASK_REPOSITORY) private readonly repo: TaskRepository,
    @Inject(BALANCE_READER) private readonly chain: BalanceReader,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(EVENT_BUS) private readonly events: EventBus,
    private readonly notifier: Notifier,
  ) {}

  onModuleInit(): void {
    this.events.on('account.deleted', ({ userId }) => this.repo.deleteForUser(userId));
    this.events.on('account.merged', ({ fromUserId, intoUserId }) => this.repo.moveAccount(fromUserId, intoUserId));
  }

  async adminList(campaignId: number): Promise<AdminTaskList> {
    return { tasks: await this.repo.adminList(campaignId) };
  }

  async put(campaignId: number, taskId: number, input: TaskInput): Promise<AdminTask> {
    if (taskId === 0) return this.repo.create(campaignId, input);
    const updated = await this.repo.update(campaignId, taskId, input);
    if (!updated) throw new DomainError('not_found', 'task_not_found');
    return updated;
  }

  async remove(campaignId: number, taskId: number): Promise<void> {
    const result = await this.repo.remove(campaignId, taskId);
    if (result === 'in_use') throw new DomainError('conflict', 'task_in_use');
    if (result === 'missing') throw new DomainError('not_found', 'task_not_found');
  }

  async mine(userId: number): Promise<TaskList> {
    return { tasks: await this.repo.forUser(userId) };
  }

  private async view(userId: number, campaignId: number, taskId: number): Promise<TaskView> {
    const found = (await this.repo.forUser(userId)).find((t) => t.id === taskId && t.campaignId === campaignId);
    if (!found) throw new DomainError('not_found', 'task_not_found');
    return found;
  }

  /** Begins holding: one of the person's own proven wallets must already hold the minimum. */
  async start(userId: number, campaignId: number, taskId: number): Promise<TaskView> {
    const task = await this.repo.find(campaignId, taskId);
    if (!task || !task.enabled) throw new DomainError('not_found', 'task_not_found');
    if (!(await this.repo.wonCampaign(userId, campaignId))) throw new DomainError('forbidden', 'not_a_winner');
    if (await this.repo.progress(taskId, userId)) throw new DomainError('conflict', 'task_already_started');
    for (const address of (await this.repo.provenAddresses(userId)).filter((a) => isSolanaAddress(a))) {
      // one wallet backs one person per task: handing it over after starting does not earn a second bonus
      if (await this.repo.addressInUse(taskId, address, userId)) continue;
      const { amount, decimals } = await this.read(task, address);
      if (amount >= toBaseUnits(task.minAmount, decimals)) {
        if (!(await this.repo.startProgress(taskId, userId, address))) throw new DomainError('conflict', 'task_already_started');
        return this.view(userId, campaignId, taskId);
      }
    }
    throw new DomainError('conflict', 'insufficient_balance');
  }

  /** The person asks for a fresh look at their own task. */
  async check(userId: number, campaignId: number, taskId: number): Promise<TaskView> {
    const task = await this.repo.find(campaignId, taskId);
    const progress = task ? await this.repo.progress(taskId, userId) : null;
    if (!task || !progress) throw new DomainError('not_found', 'task_not_found');
    if (progress.status === 'holding') await this.evaluate(task, progress);
    return this.view(userId, campaignId, taskId);
  }

  /** Re-checks everyone who is holding; one failing read never stops the rest. */
  async checkAll(): Promise<TaskCheckSummary> {
    const summary: TaskCheckSummary = { checked: 0, completed: 0, broken: 0, failed: 0 };
    for (const row of await this.repo.holding(500)) {
      summary.checked += 1;
      const verdict = await this.evaluate(row.task, row);
      if (verdict === 'completed') summary.completed += 1;
      else if (verdict === 'broken') summary.broken += 1;
      else if (verdict === 'failed') summary.failed += 1;
    }
    return summary;
  }

  payouts(): Promise<TaskPayoutList> {
    return this.repo.payouts();
  }

  async markPaid(taskId: number, userId: number, txHash: string): Promise<void> {
    const result = await this.repo.markPaid(taskId, userId, txHash);
    if (result === 'already_paid') throw new DomainError('conflict', 'already_paid');
    if (result === 'missing') throw new DomainError('not_found', 'nothing_to_pay');
  }

  private async read(task: TaskRow, address: string) {
    try {
      return await this.chain.balanceOf(task.tokenAddress, address);
    } catch (e) {
      if (e instanceof DomainError) throw e;
      throw new DomainError('unavailable', 'balance_unavailable');
    }
  }

  private async evaluate(task: TaskRow, progress: ProgressRow): Promise<Verdict> {
    let balance: { amount: bigint; decimals: number };
    try {
      balance = await this.read(task, progress.address);
    } catch {
      return 'failed';
    }
    const dropped = balance.amount < toBaseUnits(task.minAmount, balance.decimals);
    const done = !dropped && this.clock.now().getTime() >= progress.startedAt.getTime() + task.holdDays * DAY;
    const status = dropped ? 'broken' : done ? 'completed' : 'holding';
    await this.repo.settle(progress.taskId, progress.userId, status);
    if (status === 'completed') {
      await this.notifier.send({
        userId: progress.userId, kind: 'task_completed', link: '/tasks/',
        title: { tr: 'Görev tamamlandı', en: 'Task completed' },
        body: { tr: `${task.title.tr}: ek ödülün hazırlanıyor.`, en: `${task.title.en}: your extra reward is on its way.` },
      });
    } else if (status === 'broken') {
      await this.notifier.send({
        userId: progress.userId, kind: 'task_broken', link: '/tasks/',
        title: { tr: 'Görev bozuldu', en: 'Task broken' },
        body: { tr: `${task.title.tr}: bakiye eşiğin altına düştü.`, en: `${task.title.en}: the balance fell below the minimum.` },
      });
    }
    return status;
  }
}
