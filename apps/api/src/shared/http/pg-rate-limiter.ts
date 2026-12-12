import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { POOL } from '../db/tokens.js';
import type { RateLimiter } from '../kernel/rate-limiter.js';

/**
 * A sliding window shared by every API replica, kept in Postgres (an unlogged table).
 * The count is this window's hits plus the previous window's, weighted by how much of it still overlaps;
 * a refused call is not counted, so waiting is enough to get back in.
 */
@Injectable()
export class PgRateLimiter implements RateLimiter {
  private calls = 0;

  constructor(@Inject(POOL) private readonly pool: Pool, private readonly now: () => number = Date.now) {}

  async hit(key: string, limit: number, windowSeconds: number): Promise<boolean> {
    const seconds = this.now() / 1000;
    const current = Math.floor(seconds / windowSeconds) * windowSeconds;
    const overlap = 1 - (seconds - current) / windowSeconds; // how much of the previous window still counts
    const { rows } = await this.pool.query<{ ok: number }>(
      `with prev as (select coalesce((select hits from core.rate_limits where key = $1 and window_start = $3), 0) * $4::float8 as h),
       up as (
         insert into core.rate_limits as r (key, window_start, hits)
         select $1, $2, 1 where (select h from prev) < $5
         on conflict (key, window_start) do update set hits = r.hits + 1 where r.hits + (select h from prev) < $5
         returning 1)
       select count(*)::int as ok from up`,
      [key, current, current - windowSeconds, overlap, limit],
    );
    if (++this.calls % 500 === 0) {
      // old windows are useless; sweep them now and then instead of on every call
      void this.pool.query('delete from core.rate_limits where window_start < $1', [Math.floor(seconds) - 2 * 86_400]).catch(() => undefined);
    }
    return rows[0]!.ok === 1;
  }
}
