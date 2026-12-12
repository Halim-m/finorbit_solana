import { Injectable } from '@nestjs/common';
import { asc, eq, sql } from 'drizzle-orm';
import type { BoardInput, BoardView } from '@finscope/contracts';
import { DbContext, isUniqueViolation } from '../../../shared/db/transaction-context.js';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import type { BoardRepository, BoardScoreRow } from '../ports/board-repository.js';
import { leaderboardScores, leaderboards } from './leaderboards.schema.js';

const toView = (r: typeof leaderboards.$inferSelect): BoardView => ({
  id: r.id, key: r.key, title: r.title, kind: r.kind as BoardView['kind'], metric: r.metric, unit: r.unit, enabled: r.enabled, position: r.position,
});
const values = (i: BoardInput) => ({
  key: i.key, title: i.title, kind: i.kind, metric: i.kind === 'metric' ? (i.metric ?? null) : null, unit: i.unit ?? null, enabled: i.enabled, position: i.position,
});

@Injectable()
export class DrizzleBoardRepository implements BoardRepository {
  constructor(private readonly context: DbContext) {}
  private get db() {
    return this.context.current();
  }

  async list(onlyEnabled: boolean) {
    const rows = await this.db.select().from(leaderboards).where(onlyEnabled ? eq(leaderboards.enabled, true) : undefined).orderBy(asc(leaderboards.position), asc(leaderboards.id));
    return rows.map(toView);
  }

  async find(id: number) {
    const [row] = await this.db.select().from(leaderboards).where(eq(leaderboards.id, id));
    return row ? toView(row) : null;
  }

  async create(input: BoardInput) {
    try {
      const [row] = await this.db.insert(leaderboards).values(values(input)).returning();
      return toView(row!);
    } catch (e) {
      if (isUniqueViolation(e)) throw new DomainError('conflict', 'board_key_taken');
      throw e;
    }
  }

  async update(id: number, input: BoardInput) {
    try {
      const [row] = await this.db.update(leaderboards).set(values(input)).where(eq(leaderboards.id, id)).returning();
      return row ? toView(row) : null;
    } catch (e) {
      if (isUniqueViolation(e)) throw new DomainError('conflict', 'board_key_taken');
      throw e;
    }
  }

  async remove(id: number) {
    await this.db.delete(leaderboards).where(eq(leaderboards.id, id));
  }

  async replaceScores(id: number, scores: { userId: number; score: number }[]) {
    await this.db.delete(leaderboardScores).where(eq(leaderboardScores.boardId, id));
    if (scores.length === 0) return;
    // only accounts that exist and are active: a deleted person must not reappear through a late batch
    await this.db.execute(sql`
      insert into core.leaderboard_scores (board_id, user_id, score, computed_at)
      select ${id}, v.user_id, v.score, now()
      from jsonb_to_recordset(${JSON.stringify(scores.map((s) => ({ user_id: s.userId, score: s.score })))}::jsonb) as v(user_id bigint, score numeric)
      join core.users u on u.id = v.user_id and u.status = 'active'
      on conflict (board_id, user_id) do update set score = excluded.score, computed_at = excluded.computed_at`);
  }

  async top(id: number, limit: number): Promise<BoardScoreRow[]> {
    const result = await this.db.execute(sql`
      select s.user_id::int as user_id, trim_scale(s.score)::text as score,
             -- a nickname, or nothing that points at a wallet (scores and claims are public)
             coalesce(u.nickname, 'Anonim') as label
      from core.leaderboard_scores s join core.users u on u.id = s.user_id and u.status = 'active'
      where s.board_id = ${id} and s.score > 0 order by s.score desc, s.user_id limit ${limit}`);
    return (result.rows as { user_id: number; score: string; label: string }[]).map((r) => ({ userId: r.user_id, score: r.score, label: r.label }));
  }

  async scoreOf(id: number, userId: number) {
    const result = await this.db.execute(sql`select trim_scale(score)::text as score from core.leaderboard_scores where board_id = ${id} and user_id = ${userId} and score > 0`);
    return (result.rows[0] as { score: string } | undefined)?.score ?? null;
  }

  async rankOf(id: number, score: string) {
    const result = await this.db.execute(sql`
      select count(*)::int as n from core.leaderboard_scores s join core.users u on u.id = s.user_id and u.status = 'active'
      where s.board_id = ${id} and s.score > ${score}::numeric`);
    return ((result.rows[0] as { n: number }).n) + 1;
  }

  async deleteScoresForUser(userId: number) {
    await this.db.delete(leaderboardScores).where(eq(leaderboardScores.userId, userId));
  }
}
