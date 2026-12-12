import { Injectable } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import type { ProfileSummary } from '@finscope/contracts';
import { DbContext } from '../../../shared/db/transaction-context.js';
import type { ProfileRepository } from '../ports/profile-repository.js';
import { profileSummaries } from './profile.schema.js';

@Injectable()
export class DrizzleProfileRepository implements ProfileRepository {
  constructor(private readonly context: DbContext) {}
  private get db() {
    return this.context.current();
  }

  async get(userId: number) {
    const [row] = await this.db.select({ summary: profileSummaries.summary }).from(profileSummaries).where(eq(profileSummaries.userId, userId));
    return row?.summary ?? null;
  }

  async upsertMany(items: { userId: number; summary: ProfileSummary }[]) {
    if (items.length === 0) return;
    // only accounts that still exist: a deleted person must not come back through a late batch
    await this.db.execute(sql`
      insert into core.profile_summaries (user_id, summary, computed_at)
      select v.user_id, v.summary, now()
      from jsonb_to_recordset(${JSON.stringify(items.map((i) => ({ user_id: i.userId, summary: i.summary })))}::jsonb) as v(user_id bigint, summary jsonb)
      join core.users u on u.id = v.user_id and u.status = 'active'
      on conflict (user_id) do update set summary = excluded.summary, computed_at = excluded.computed_at`);
  }

  async deleteForUser(userId: number) {
    await this.db.delete(profileSummaries).where(eq(profileSummaries.userId, userId));
  }
}
