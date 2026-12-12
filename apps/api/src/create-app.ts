import { existsSync } from 'node:fs';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import fastifyStatic from '@fastify/static';
import type { Type } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module.js';
import type { Env } from './shared/config/env.js';

/** One proxy (Caddy) in front: trust only it, so the client address is the last
 *  X-Forwarded-For entry and anything a client prepends is ignored. */
export const newAdapter = () =>
  new FastifyAdapter({ trustProxy: (_address, hop) => hop < 1, bodyLimit: 256 * 1024 });

export async function configureApp(app: NestFastifyApplication, env?: Pick<Env, 'CONSOLE_DIR' | 'CORS_ORIGINS'>): Promise<NestFastifyApplication> {
  app.useLogger(app.get(Logger));
  app.enableShutdownHooks();
  // apps send `content-type: application/json` on every call, including ones without a body (join, publish, logout);
  // Fastify's default parser answers those with 400, so an empty body is read as "no body"
  const strict = app.getHttpAdapter().getInstance().getDefaultJsonParser('error', 'error');
  app.useBodyParser('application/json', { bodyLimit: 256 * 1024 }, (request, body, done) => {
    if ((body as Buffer).length === 0) return done(null, undefined);
    strict(request as never, (body as Buffer).toString('utf8'), done);
  });
  // the API is read by the web app from another origin: bearer tokens, plus the refresh cookie on /auth. Credentials
  // are allowed only for the fixed origin list (never a wildcard), and @fastify/cors adds Vary: Origin.
  await app.register(helmet, {
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    // the console shows token logos straight from CoinGecko's image hosts; nothing else is loaded from elsewhere
    contentSecurityPolicy: { directives: { 'img-src': ["'self'", 'data:', 'https://coin-images.coingecko.com', 'https://assets.geckoterminal.com'] } },
  });
  const origins = (env?.CORS_ORIGINS ?? '').split(',').map((o) => o.trim()).filter(Boolean);
  const appCors = { origin: origins.length ? origins : false, credentials: true, methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'], maxAge: 600 };
  // Solana Actions (Blinks) are fetched by wallets and Blink clients from any origin, without credentials: the spec
  // asks for these headers on /actions* and /actions.json (nothing there reads a cookie or bearer token)
  const actionsCors = {
    origin: '*', credentials: false, methods: ['GET', 'POST', 'PUT', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Content-Encoding', 'Accept-Encoding', 'X-Accept-Action-Version', 'X-Accept-Blockchain-Ids'],
    exposedHeaders: ['X-Action-Version', 'X-Blockchain-Ids'],
  };
  await app.register(cors, {
    delegator: (request, callback) => callback(null, (request.url ?? '').startsWith('/actions') ? actionsCors : appCors),
  });
  // the admin console: static files only, every action behind the allowlisted sign-in the API enforces
  if (env?.CONSOLE_DIR && existsSync(env.CONSOLE_DIR)) {
    await app.register(fastifyStatic, { root: env.CONSOLE_DIR, prefix: '/console/' });
  }
  return app;
}

export async function createApp(
  env: Env,
  options: { extraModules?: Type[] } = {},
): Promise<NestFastifyApplication> {
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule.forRoot(env, options.extraModules),
    newAdapter(),
    { bufferLogs: true },
  );
  return configureApp(app, env);
}
