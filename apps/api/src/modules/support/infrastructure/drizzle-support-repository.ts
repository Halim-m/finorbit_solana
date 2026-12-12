import { Injectable } from '@nestjs/common';
import { and, desc, eq, gt, sql } from 'drizzle-orm';
import type { AdminSupportItem, SupportBody, SupportItem } from '@finscope/contracts';
import { DbContext } from '../../../shared/db/transaction-context.js';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import type { SupportRepository } from '../ports/support-repository.js';
import { supportRequests } from './support.schema.js';

const toItem = (r: typeof supportRequests.$inferSelect): SupportItem => ({
  id: r.id, kind: r.kind as SupportItem['kind'], status: r.status as SupportItem['status'], token: r.token, network: r.network,
  txHash: r.txHash, message: r.message, reply: r.reply, createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString(),
});

@Injectable()
export class DrizzleSupportRepository implements SupportRepository {
  constructor(private readonly context: DbContext) {}
  private get db() {
    return this.context.current();
  }

  async create(userId: number, input: SupportBody) {
    const [row] = await this.db.insert(supportRequests).values({
      userId, kind: input.kind, token: input.token || null, network: input.network || null, txHash: input.txHash ?? null, message: input.message,
    }).returning();
    return toItem(row!);
  }

  async countSince(userId: number, since: Date) {
    const [r] = await this.db.select({ n: sql<number>`count(*)::int` }).from(supportRequests)
      .where(and(eq(supportRequests.userId, userId), gt(supportRequests.createdAt, since)));
    return r?.n ?? 0;
  }

  async listForUser(userId: number) {
    const rows = await this.db.select().from(supportRequests).where(eq(supportRequests.userId, userId)).orderBy(desc(supportRequests.createdAt)).limit(50);
    return rows.map(toItem);
  }

  async adminList(status: string | undefined) {
    const result = await this.db.execute(sql`
      select r.id::int as id, r.user_id::int as user_id, r.kind, r.status, r.token, r.network, r.tx_hash, r.message, r.reply, r.created_at, r.updated_at,
             coalesce(u.nickname, u.name, (select email from core.user_identities i where i.user_id = u.id order by i.last_login_at desc limit 1)) as who
      from core.support_requests r join core.users u on u.id = r.user_id
      ${status ? sql`where r.status = ${status}` : sql``}
      order by r.created_at desc limit 200`);
    return (result.rows as Record<string, unknown>[]).map((r): AdminSupportItem => ({
      id: r.id as number, userId: r.user_id as number, who: (r.who as string | null) ?? null,
      kind: r.kind as AdminSupportItem['kind'], status: r.status as AdminSupportItem['status'],
      token: (r.token as string | null) ?? null, network: (r.network as string | null) ?? null, txHash: (r.tx_hash as string | null) ?? null,
      message: r.message as string, reply: (r.reply as string | null) ?? null,
      createdAt: new Date(r.created_at as string).toISOString(), updatedAt: new Date(r.updated_at as string).toISOString(),
    }));
  }

  async find(id: number) {
    const [row] = await this.db.select({ userId: supportRequests.userId }).from(supportRequests).where(eq(supportRequests.id, id));
    return row ?? null;
  }

  async answer(id: number, status: string, reply: string | null) {
    const [row] = await this.db.update(supportRequests).set({ status, reply, updatedAt: sql`now()` }).where(eq(supportRequests.id, id)).returning();
    if (!row) throw new DomainError('not_found', 'support_request_not_found');
    return toItem(row);
  }

  async deleteForUser(userId: number) {
    await this.db.delete(supportRequests).where(eq(supportRequests.userId, userId));
  }

  async moveAccount(fromUserId: number, intoUserId: number) {
    await this.db.update(supportRequests).set({ userId: intoUserId }).where(eq(supportRequests.userId, fromUserId));
  }
}
