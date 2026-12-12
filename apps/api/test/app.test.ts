import 'reflect-metadata';
import { Body, Controller, Get, Ip, Module, Post, Req } from '@nestjs/common';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { ErrorResponse, HealthResponse } from '@finscope/contracts';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { z } from 'zod';
import { createApp } from '../src/create-app.js';
import { DomainError } from '../src/shared/kernel/domain-error.js';
import { ZodPipe } from '../src/shared/http/zod.pipe.js';
import { loadEnv } from '../src/shared/config/env.js';
import { POOL } from '../src/shared/db/database.module.js';

@Controller('probe')
class ProbeController {
  @Get('taken')
  taken() {
    throw new DomainError('conflict', 'wallet_taken');
  }

  @Get('boom')
  boom() {
    throw new Error('secret internal detail');
  }

  @Get('ip')
  ip(@Ip() ip: string) {
    return { ip };
  }

  @Get('request-id')
  requestId(@Req() request: { id: string }) {
    return { id: request.id };
  }

  @Post('noop')
  noop() {
    return { ok: true };
  }

  @Post('echo')
  echo(@Body(new ZodPipe(z.object({ n: z.number() }))) body: { n: number }) {
    return body;
  }
}

@Module({ controllers: [ProbeController] })
class ProbeModule {}

describe('application', () => {
  let app: NestFastifyApplication;

  beforeAll(async () => {
    app = await createApp(
      loadEnv({
        APP_ENV: 'test',
        DATABASE_URL: inject('databaseUrl'),
        LOG_LEVEL: 'error',
        APP_JWT_SECRET: 'x'.repeat(40), // test only
      }),
      { extraModules: [ProbeModule] },
    );
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });

  afterAll(() => app.close());

  it('answers /healthz per the contract when the database is up', async () => {
    const res = await app.inject({ method: 'GET', url: '/healthz' });
    expect(res.statusCode).toBe(200);
    expect(HealthResponse.parse(res.json())).toEqual({ status: 'ok', database: 'up' });
  });

  it('applied the migrations into the core schema', async () => {
    const pool = app.get<Pool>(POOL);
    const { rows } = await pool.query(
      "select table_name from information_schema.tables where table_schema = 'core'",
    );
    expect(rows.map((r) => r.table_name)).toContain('outbox_events');
  });

  it('turns a domain error into its code and status', async () => {
    const res = await app.inject({ method: 'GET', url: '/probe/taken' });
    expect(res.statusCode).toBe(409);
    expect(ErrorResponse.parse(res.json())).toEqual({ code: 'wallet_taken' });
  });

  it('rejects a body that breaks the contract with field-level details', async () => {
    const res = await app.inject({ method: 'POST', url: '/probe/echo', payload: { n: 'x' } });
    expect(res.statusCode).toBe(422);
    expect(res.json().code).toBe('validation_failed');
    expect(res.json().details[0].path).toBe('n');
  });

  it('never tells the client about internal failures', async () => {
    const res = await app.inject({ method: 'GET', url: '/probe/boom' });
    expect(res.statusCode).toBe(500);
    expect(res.body).toBe(JSON.stringify({ code: 'internal_error' }));
  });

  it('lets pages show token logos from CoinGecko\'s image hosts and nothing else from elsewhere', async () => {
    const res = await app.inject({ method: 'GET', url: '/healthz' });
    const csp = String(res.headers['content-security-policy']);
    expect(csp).toContain("img-src 'self' data: https://coin-images.coingecko.com https://assets.geckoterminal.com");
    expect(csp).toContain("default-src 'self'");
  });

  it('uses the same error shape for unknown routes', async () => {
    const res = await app.inject({ method: 'GET', url: '/nope' });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ code: 'not_found' });
  });

  it('takes the client address from the proxy, not from what the client claims', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/probe/ip',
      remoteAddress: '10.0.0.2',
      headers: { 'x-forwarded-for': '6.6.6.6, 203.0.113.7' },
    });
    expect(res.json()).toEqual({ ip: '203.0.113.7' });
  });

  it('accepts a JSON content type with no body (join, publish and logout send none)', async () => {
    const res = await app.inject({ method: 'POST', url: '/probe/noop', headers: { 'content-type': 'application/json' } });
    expect(res.statusCode).toBe(201);
    const bad = await app.inject({ method: 'POST', url: '/probe/echo', headers: { 'content-type': 'application/json' }, payload: '{nope' });
    expect(bad.statusCode).toBe(400);
    const poisoned = await app.inject({ method: 'POST', url: '/probe/echo', headers: { 'content-type': 'application/json' }, payload: '{"__proto__":{"n":1}}' });
    expect(poisoned.statusCode).toBe(400);
  });

  it('refuses bodies over the limit', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/probe/echo',
      payload: { n: 1, pad: 'x'.repeat(300 * 1024) },
    });
    expect(res.statusCode).toBe(413);
    expect(ErrorResponse.parse(res.json()).code).toBe('http_413');
  });
});
