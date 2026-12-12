import 'reflect-metadata';
import { createHash } from 'node:crypto';
import { Test } from '@nestjs/testing';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair, type JWK } from 'jose';
import { AppModule } from '../src/app.module.js';
import { configureApp, newAdapter } from '../src/create-app.js';
import { KEY_RESOLVER } from '../src/modules/identity/index.js';
import { loadEnv } from '../src/shared/config/env.js';

export const GOOGLE_AUD = 'test-client.apps.googleusercontent.com';
export const APPLE_AUD = 'com.finscope.app';

const keys = await generateKeyPair('RS256');
const jwk: JWK = { ...(await exportJWK(keys.publicKey)), alg: 'RS256', kid: 'test' };
const localKeys = createLocalJWKSet({ keys: [jwk] });

interface TokenOptions {
  provider?: 'google' | 'apple';
  sub?: string;
  email?: string | null;
  verified?: boolean;
  aud?: string;
  expiresIn?: string;
  nonce?: string;
  name?: string;
}

/** An ID token as Google or Apple would sign it, verifiable against the local key set. */
export function idToken(options: TokenOptions = {}): Promise<string> {
  const { provider = 'google', sub = 'g-1', email = 'ayse@example.com', verified = true } = options;
  const claims: Record<string, unknown> = {};
  if (email) {
    claims['email'] = email;
    claims['email_verified'] = provider === 'google' ? verified : String(verified);
  }
  if (options.nonce) claims['nonce'] = createHash('sha256').update(options.nonce).digest('hex');
  if (options.name) claims['name'] = options.name;
  return new SignJWT(claims)
    .setProtectedHeader({ alg: 'RS256', kid: 'test' })
    .setSubject(sub)
    .setJti(crypto.randomUUID()) // real tokens all differ; two made in the same second here must too
    .setIssuer(provider === 'google' ? 'https://accounts.google.com' : 'https://appleid.apple.com')
    .setAudience(options.aud ?? (provider === 'google' ? GOOGLE_AUD : APPLE_AUD))
    .setIssuedAt()
    .setExpirationTime(options.expiresIn ?? '10m')
    .sign(keys.privateKey);
}

export async function buildApp(
  databaseUrl: string,
  extra: Record<string, string> = {},
  overrides: [symbol, unknown][] = [],
): Promise<NestFastifyApplication> {
  const env = loadEnv({
    APP_ENV: 'test',
    DATABASE_URL: databaseUrl,
    LOG_LEVEL: 'error',
    APP_JWT_SECRET: 'x'.repeat(40), // test only
    ADMIN_EMAILS: 'admin@example.com',
    GOOGLE_CLIENT_IDS: `other-client,${GOOGLE_AUD}`,
    APPLE_AUDIENCES: APPLE_AUD,
    ...extra,
  });
  let builder = Test.createTestingModule({ imports: [AppModule.forRoot(env)] })
    .overrideProvider(KEY_RESOLVER)
    .useValue(() => localKeys);
  for (const [token, value] of overrides) builder = builder.overrideProvider(token).useValue(value);
  const module = await builder.compile();
  const app = module.createNestApplication<NestFastifyApplication>(newAdapter(), { bufferLogs: true });
  await configureApp(app, env);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  return app;
}
