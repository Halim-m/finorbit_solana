import { Injectable } from '@nestjs/common';
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { AdminTask, TaskInput, TaskPayoutList, TaskView } from '@finscope/contracts';
import { DbContext } from '../../../shared/db/transaction-context.js';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import type { ProgressRow, TaskRepository, TaskRow } from '../ports/task-ports.js';
import { campaignTasks, taskProgress } from './tasks.schema.js';

const rows = <T>(r: { rows: unknown[] }) => r.rows as T[];
const toRow = (t: typeof campaignTasks.$inferSelect): TaskRow => ({
  id: t.id, campaignId: t.campaignId, tokenAddress: t.tokenAddress, chainId: t.chainId, minAmount: t.minAmount, holdDays: t.holdDays,
  bonus: t.bonus, title: t.title, enabled: t.enabled,
});
const trim = (n: string) => (n.includes('.') ? n.replace(/0+$/, '').replace(/\.$/, '') : n);
const values = (campaignId: number, i: TaskInput) => ({
  campaignId, title: i.title, body: i.body, tokenAddress: i.tokenAddress.toLowerCase(), chainId: i.chainId, minAmount: i.minAmount,
  holdDays: i.holdDays, bonus: i.bonus, enabled: i.enabled,
});

@Injectable()
export class DrizzleTaskRepository implements TaskRepository {
  constructor(private readonly context: DbContext) {}
  private get db() {
    return this.context.current();
  }

  async adminList(campaignId: number): Promise<AdminTask[]> {
    const result = await this.db.execute(sql`
      select t.*, coalesce(sum((p.status = 'holding')::int), 0)::int as holding, coalesce(sum((p.status = 'completed')::int), 0)::int as completed,
             coalesce(sum((p.status = 'broken')::int), 0)::int as broken
      from core.campaign_tasks t left join core.task_progress p on p.task_id = t.id
      where t.campaign_id = ${campaignId} group by t.id order by t.id`);
    return rows<Record<string, unknown>>(result).map((r) => ({
      id: Number(r.id), campaignId: Number(r.campaign_id), title: r.title as AdminTask['title'], body: r.body as AdminTask['body'],
      tokenAddress: r.token_address as string, chainId: r.chain_id as number, minAmount: trim(r.min_amount as string), holdDays: r.hold_days as number,
      bonus: trim(r.bonus as string), enabled: r.enabled as boolean, holding: r.holding as number, completed: r.completed as number, broken: r.broken as number,
    }));
  }

  async create(campaignId: number, input: TaskInput) {
    const [row] = await this.db.insert(campaignTasks).values(values(campaignId, input)).returning();
    return { ...this.view(row!), holding: 0, completed: 0, broken: 0 };
  }

  async update(campaignId: number, id: number, input: TaskInput) {
    const [row] = await this.db.update(campaignTasks).set(values(campaignId, input)).where(and(eq(campaignTasks.id, id), eq(campaignTasks.campaignId, campaignId))).returning();
    if (!row) return null;
    const [counts] = rows<{ holding: number; completed: number; broken: number }>(await this.db.execute(sql`
      select coalesce(sum((status = 'holding')::int), 0)::int as holding, coalesce(sum((status = 'completed')::int), 0)::int as completed,
             coalesce(sum((status = 'broken')::int), 0)::int as broken from core.task_progress where task_id = ${id}`));
    return { ...this.view(row), ...counts! };
  }

  private view(t: typeof campaignTasks.$inferSelect) {
    return {
      id: t.id, campaignId: t.campaignId, title: t.title, body: t.body, tokenAddress: t.tokenAddress, chainId: t.chainId,
      minAmount: trim(t.minAmount), holdDays: t.holdDays, bonus: trim(t.bonus), enabled: t.enabled,
    };
  }

  async remove(campaignId: number, id: number) {
    const [{ n } = { n: 0 }] = rows<{ n: number }>(await this.db.execute(sql`select count(*)::int as n from core.task_progress where task_id = ${id}`));
    if (n > 0) return 'in_use' as const;
    const deleted = await this.db.delete(campaignTasks).where(and(eq(campaignTasks.id, id), eq(campaignTasks.campaignId, campaignId))).returning({ id: campaignTasks.id });
    return deleted.length ? ('removed' as const) : ('missing' as const);
  }

  async find(campaignId: number, id: number) {
    const [row] = await this.db.select().from(campaignTasks).where(and(eq(campaignTasks.id, id), eq(campaignTasks.campaignId, campaignId)));
    return row ? toRow(row) : null;
  }

  async forUser(userId: number): Promise<TaskView[]> {
    const result = await this.db.execute(sql`
      select t.id::int as id, t.campaign_id::int as campaign_id, c.title as campaign_title, t.title, t.body, t.min_amount, t.hold_days, t.bonus,
             p.status, p.started_at, p.last_checked_at, p.paid_tx
      from core.entitlements e
      join core.campaign_tasks t on t.campaign_id = e.campaign_id and t.enabled
      join core.campaigns c on c.id = e.campaign_id
      left join core.task_progress p on p.task_id = t.id and p.user_id = e.user_id
      where e.user_id = ${userId} and e.status = 'won' order by e.created_at desc, t.id`);
    return rows<Record<string, unknown>>(result).map((r): TaskView => {
      const started = r.started_at ? new Date(r.started_at as string) : null;
      const days = started ? Math.max(0, Math.floor((Date.now() - started.getTime()) / 86_400_000)) : 0;
      const status = (r.status as string | null) ?? 'available';
      return {
        id: r.id as number, campaignId: r.campaign_id as number, campaignTitle: r.campaign_title as TaskView['campaignTitle'],
        title: r.title as TaskView['title'], body: r.body as TaskView['body'], minAmount: trim(r.min_amount as string), holdDays: r.hold_days as number,
        bonus: trim(r.bonus as string), status: status as TaskView['status'],
        startedAt: started ? started.toISOString() : null,
        daysHeld: status === 'completed' ? (r.hold_days as number) : Math.min(days, r.hold_days as number),
        lastCheckedAt: r.last_checked_at ? new Date(r.last_checked_at as string).toISOString() : null, paid: r.paid_tx !== null && r.paid_tx !== undefined,
      };
    });
  }

  async wonCampaign(userId: number, campaignId: number) {
    // a winner who will actually be paid: not removed, reward steps passed (or none), account not banned
    const [r] = rows<{ n: number }>(await this.db.execute(sql`
      select count(*)::int as n from core.entitlements e join core.users u on u.id = e.user_id and u.status = 'active'
      where e.user_id = ${userId} and e.campaign_id = ${campaignId} and e.status = 'won' and e.social_status in ('not_required', 'verified')`));
    return (r?.n ?? 0) > 0;
  }

  async provenAddresses(userId: number) {
    const result = rows<{ address: string }>(await this.db.execute(sql`
      select w.address from core.wallet_proofs p join core.wallets w on w.id = p.wallet_id where p.user_id = ${userId} order by p.verified_at`));
    return result.map((r) => r.address);
  }

  async progress(taskId: number, userId: number): Promise<ProgressRow | null> {
    const [row] = await this.db.select().from(taskProgress).where(and(eq(taskProgress.taskId, taskId), eq(taskProgress.userId, userId)));
    return row ? { taskId: row.taskId, userId: row.userId, status: row.status as ProgressRow['status'], address: row.address, startedAt: row.startedAt, lastCheckedAt: row.lastCheckedAt } : null;
  }

  async startProgress(taskId: number, userId: number, address: string) {
    const inserted = await this.db.insert(taskProgress).values({ taskId, userId, status: 'holding', address, lastCheckedAt: new Date() }).onConflictDoNothing().returning({ taskId: taskProgress.taskId });
    return inserted.length > 0;
  }

  async settle(taskId: number, userId: number, status: 'holding' | 'completed' | 'broken') {
    await this.db.update(taskProgress).set({
      status, lastCheckedAt: sql`now()`,
      completedAt: status === 'completed' ? sql`now()` : undefined, brokenAt: status === 'broken' ? sql`now()` : undefined,
    }).where(and(eq(taskProgress.taskId, taskId), eq(taskProgress.userId, userId)));
  }

  async holding(limit: number) {
    const result = await this.db.execute(sql`
      select p.task_id::int as task_id, p.user_id::int as user_id, p.status, p.address, p.started_at, p.last_checked_at,
             t.id::int as id, t.campaign_id::int as campaign_id, t.token_address, t.chain_id, t.min_amount, t.hold_days, t.bonus, t.title, t.enabled
      from core.task_progress p join core.campaign_tasks t on t.id = p.task_id
      where p.status = 'holding' order by p.last_checked_at nulls first limit ${limit}`);
    return rows<Record<string, unknown>>(result).map((r) => ({
      taskId: r.task_id as number, userId: r.user_id as number, status: 'holding' as const, address: r.address as string,
      startedAt: new Date(r.started_at as string), lastCheckedAt: r.last_checked_at ? new Date(r.last_checked_at as string) : null,
      task: {
        id: r.id as number, campaignId: r.campaign_id as number, tokenAddress: r.token_address as string, chainId: r.chain_id as number,
        minAmount: r.min_amount as string, holdDays: r.hold_days as number, bonus: r.bonus as string, title: r.title as TaskRow['title'], enabled: r.enabled as boolean,
      },
    }));
  }

  async payouts(): Promise<TaskPayoutList> {
    const result = await this.db.execute(sql`
      select p.task_id::int as task_id, p.user_id::int as user_id, t.title, p.address, t.bonus, p.completed_at, p.paid_tx
      from core.task_progress p join core.campaign_tasks t on t.id = p.task_id
      -- a bonus belongs to a payable winner only: removed, step-failed or banned people drop off the list
      join core.entitlements e on e.campaign_id = t.campaign_id and e.user_id = p.user_id and e.status = 'won'
        and e.social_status in ('not_required', 'verified')
      join core.users u on u.id = p.user_id and u.status = 'active'
      where p.status = 'completed' order by p.paid_tx is not null, p.completed_at desc limit 500`);
    return {
      payouts: rows<Record<string, unknown>>(result).map((r) => ({
        taskId: r.task_id as number, userId: r.user_id as number, title: r.title as TaskPayoutList['payouts'][number]['title'], address: r.address as string,
        bonus: trim(r.bonus as string), completedAt: new Date(r.completed_at as string).toISOString(), paidTx: (r.paid_tx as string | null) ?? null,
      })),
    };
  }

  async markPaid(taskId: number, userId: number, txHash: string) {
    // once only: a second payment would otherwise overwrite the first one's record
    const updated = await this.db.update(taskProgress).set({ paidTx: txHash })
      .where(and(eq(taskProgress.taskId, taskId), eq(taskProgress.userId, userId), eq(taskProgress.status, 'completed'), isNull(taskProgress.paidTx)))
      .returning({ taskId: taskProgress.taskId });
    if (updated.length) return 'paid' as const;
    const [row] = await this.db.select({ paidTx: taskProgress.paidTx }).from(taskProgress)
      .where(and(eq(taskProgress.taskId, taskId), eq(taskProgress.userId, userId), eq(taskProgress.status, 'completed')));
    return row?.paidTx ? ('already_paid' as const) : ('missing' as const);
  }

  async addressInUse(taskId: number, address: string, userId: number) {
    const [r] = rows<{ n: number }>(await this.db.execute(sql`
      select count(*)::int as n from core.task_progress where task_id = ${taskId} and address = ${address} and user_id <> ${userId} and status <> 'broken'`));
    return (r?.n ?? 0) > 0;
  }

  async deleteForUser(userId: number) {
    await this.db.delete(taskProgress).where(eq(taskProgress.userId, userId));
  }

  async moveAccount(fromUserId: number, intoUserId: number) {
    const clash = await this.db.execute(sql`select 1 from core.task_progress a join core.task_progress b on b.task_id = a.task_id and b.user_id = ${intoUserId} where a.user_id = ${fromUserId} limit 1`);
    if (clash.rows.length) throw new DomainError('conflict', 'merge_overlap');
    await this.db.update(taskProgress).set({ userId: intoUserId }).where(eq(taskProgress.userId, fromUserId));
  }
}
