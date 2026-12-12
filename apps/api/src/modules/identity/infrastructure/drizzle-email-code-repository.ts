import { Injectable } from '@nestjs/common';
import { and, asc, desc, eq, gte, isNull, sql } from 'drizzle-orm';
import { DbContext } from '../../../shared/db/transaction-context.js';
import type { EmailCodeRepository, StoredEmailCode } from '../ports/email-code-repository.js';
import { emailCodes } from './identity.schema.js';

@Injectable()
export class DrizzleEmailCodeRepository implements EmailCodeRepository {
  constructor(private readonly context: DbContext) {}

  private get db() {
    return this.context.current();
  }

  async insert(input: { email: string; codeHash: string; expiresAt: Date }): Promise<void> {
    await this.db.insert(emailCodes).values(input);
  }

  async createdSince(email: string, since: Date): Promise<Date[]> {
    const rows = await this.db
      .select({ at: emailCodes.createdAt })
      .from(emailCodes)
      .where(and(eq(emailCodes.email, email), gte(emailCodes.createdAt, since)))
      .orderBy(asc(emailCodes.createdAt));
    return rows.map((r) => r.at);
  }

  async failuresSince(email: string, since: Date): Promise<{ count: number; oldest: Date | null }> {
    const [row] = await this.db
      .select({ n: sql<number>`coalesce(sum(${emailCodes.attempts}), 0)::int`, oldest: sql<Date | null>`min(${emailCodes.createdAt}) filter (where ${emailCodes.attempts} > 0)` })
      .from(emailCodes)
      .where(and(eq(emailCodes.email, email), gte(emailCodes.createdAt, since)));
    return { count: row?.n ?? 0, oldest: row?.oldest ? new Date(row.oldest) : null };
  }

  async latestOpenForUpdate(email: string): Promise<StoredEmailCode | null> {
    const [row] = await this.db
      .select()
      .from(emailCodes)
      .where(and(eq(emailCodes.email, email), isNull(emailCodes.usedAt)))
      .orderBy(desc(emailCodes.createdAt))
      .limit(1)
      .for('update');
    return row ?? null;
  }

  async addAttempt(id: number): Promise<void> {
    await this.db.update(emailCodes).set({ attempts: sql`${emailCodes.attempts} + 1` }).where(eq(emailCodes.id, id));
  }

  async markUsed(id: number, at: Date): Promise<void> {
    await this.db.update(emailCodes).set({ usedAt: at }).where(eq(emailCodes.id, id));
  }
}
