import { Global, Module } from '@nestjs/common';
import { MemoryRateLimiter } from './http/memory-rate-limiter.js';
import { PgRateLimiter } from './http/pg-rate-limiter.js';
import { CLOCK, systemClock } from './kernel/clock.js';
import { EVENT_BUS } from './kernel/events.js';
import { InProcessEventBus } from './kernel/in-process-event-bus.js';
import { CAPTCHA_VERIFIER } from './kernel/captcha.js';
import { MAILER } from './kernel/mailer.js';
import { noCaptcha, TurnstileVerifier } from './captcha/turnstile-verifier.js';
import { LOCAL_RATE_LIMITER, RATE_LIMITER } from './kernel/rate-limiter.js';
import { captchaHostnames, ENV, type Env } from './config/env.js';
import type { Pool } from 'pg';
import { POOL } from './db/tokens.js';
import { createMailer } from './mail/mailer.factory.js';

@Global()
@Module({
  providers: [
    { provide: CLOCK, useValue: systemClock },
    { provide: EVENT_BUS, useClass: InProcessEventBus },
    // shared by every replica through Postgres (api-a and api-b sit behind one proxy); hot paths use the local one
    { provide: RATE_LIMITER, inject: [POOL], useFactory: (pool: Pool) => new PgRateLimiter(pool) },
    { provide: LOCAL_RATE_LIMITER, useClass: MemoryRateLimiter },
    { provide: CAPTCHA_VERIFIER, inject: [ENV], useFactory: (env: Env) => (env.TURNSTILE_SECRET ? new TurnstileVerifier(env.TURNSTILE_SECRET, captchaHostnames(env)) : noCaptcha) },
    { provide: MAILER, inject: [ENV], useFactory: (env: Env) => createMailer(env) },
  ],
  exports: [CLOCK, EVENT_BUS, RATE_LIMITER, LOCAL_RATE_LIMITER, MAILER, CAPTCHA_VERIFIER],
})
export class KernelModule {}
