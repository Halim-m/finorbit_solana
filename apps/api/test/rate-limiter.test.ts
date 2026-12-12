import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { PgRateLimiter } from '../src/shared/http/pg-rate-limiter.js';
import { POOL } from '../src/shared/db/tokens.js';
import { buildApp } from './support.js';

let app: NestFastifyApplication;
let pool: Pool;
beforeAll(async () => {
  app = await buildApp(inject('databaseUrl'));
  pool = app.get<Pool>(POOL);
});
afterAll(() => app.close());

describe('shared rate limiter', () => {
  it('lets `limit` calls through, refuses the rest, and two replicas share the count', async () => {
    let t = 1_000_000_020_000; // the start of a 60-second window
    const a = new PgRateLimiter(pool, () => t);
    const b = new PgRateLimiter(pool, () => t);
    const key = `k-${Math.random()}`;
    const results = [];
    for (let i = 0; i < 3; i++) results.push(await a.hit(key, 4, 60));
    results.push(await b.hit(key, 4, 60));
    results.push(await b.hit(key, 4, 60));
    results.push(await a.hit(key, 4, 60));
    expect(results).toEqual([true, true, true, true, false, false]);
    // refused calls are not counted: stored hits stay at the limit
    expect((await pool.query('select sum(hits)::int as n from core.rate_limits where key = $1', [key])).rows[0].n).toBe(4);
    // half way into the next window half of the previous one still counts: 4 * 0.5 = 2, so two more fit
    t += 90_000;
    const next = [await a.hit(key, 4, 60), await b.hit(key, 4, 60), await a.hit(key, 4, 60)];
    expect(next).toEqual([true, true, false]);
    // two windows later it is all forgotten
    t += 120_000;
    expect(await a.hit(key, 4, 60)).toBe(true);
  });

  it('keeps keys apart', async () => {
    const t = () => 2_000_000_000_000;
    const a = new PgRateLimiter(pool, t);
    expect(await a.hit('x-one', 1, 60)).toBe(true);
    expect(await a.hit('x-one', 1, 60)).toBe(false);
    expect(await a.hit('x-two', 1, 60)).toBe(true);
  });
});
