import { z } from 'zod';

/** An optional setting left empty in an env file (`X_API_KEY=`) counts as unset. */
const unsetIfEmpty = <T extends z.ZodType>(type: T) => z.preprocess((v) => (v === '' ? undefined : v), type.optional());

const EnvSchema = z
  .object({
  APP_ENV: z.enum(['test', 'prototype', 'production']),
  PORT: z.coerce.number().int().positive().default(8000),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  DATABASE_URL: z.string().min(1),
  APP_JWT_SECRET: z.string().min(32),
  // prototype/test only: lets scripts and developers sign in without Google or Apple. Production refuses to start with it set.
  DEV_LOGIN_SECRET: z.string().min(24).optional(),
  // prototype/test only: POST /auth/demo signs in as one fixed demo user, no secret, so anyone can look around the app
  DEMO_LOGIN: z.enum(['true', 'false']).default('false'),
  // email sign-in codes: Gmail by default (an app password), or any SMTP host; unset = codes go to the log (not allowed in production)
  MAIL_USER: z.string().min(3).optional(),
  MAIL_PASSWORD: z.string().min(8).optional(),
  MAIL_FROM: z.string().min(3).optional(),
  SMTP_HOST: z.string().min(3).optional(),
  // browser origins allowed to call the API (the web app and the landing site), comma-separated; the finscope.halimmalcok.com
  // ones stay while the old addresses redirect to finorbit.app (a tab opened before the move keeps working)
  CORS_ORIGINS: z.string().default('https://finorbit.app,https://app.finscope.halimmalcok.com,https://finscope.halimmalcok.com'),
  // Cloudflare Turnstile secret for the sign-in challenge. Set = every email-code and wallet sign-in request must carry a
  // passing token (fail closed). Required in production; unset (prototype/test only) = no challenge.
  TURNSTILE_SECRET: z.string().min(10).optional(),
  // hostnames a Turnstile token may have been solved on (comma-separated); default: the hosts of CORS_ORIGINS
  TURNSTILE_HOSTNAMES: z.string().optional(),
  ACCESS_TTL_SECONDS: z.coerce.number().int().positive().default(900),
  REFRESH_TTL_DAYS: z.coerce.number().int().positive().default(30),
  // OAuth client ids the ID token may be issued to (iOS, Android, web), comma-separated
  GOOGLE_CLIENT_IDS: z.string().default(''),
  // Apple "aud": the app's bundle id (and a Services ID for web), comma-separated
  APPLE_AUDIENCES: z.string().default(''),
  // Solana: the cluster everything runs on (rewards, sign-in, balances) and an RPC for it. devnet for the hackathon.
  SOLANA_CLUSTER: z.enum(['mainnet-beta', 'devnet', 'testnet']).default('devnet'),
  SOLANA_RPC_URL: z.string().url().default('https://api.devnet.solana.com'),
  // Solana mainnet RPC for reading real token balances (holding eligibility, hold-token tasks): the tokens and their
  // CoinGecko prices live on mainnet, whatever cluster rewards run on
  SOLANA_DATA_RPC_URL: z.string().url().default('https://api.mainnet-beta.solana.com'),
  // the SPL mint rewards are paid in; unset = Circle's USDC for SOLANA_CLUSTER
  REWARD_MINT: unsetIfEmpty(z.string().min(32).max(44)),
  // the treasury that pays claims, as the JSON byte array `solana-keygen` writes (or base58). It only co-signs
  // claim transfers; the winner signs too and pays the fee. Unset = claims are unavailable.
  TREASURY_SECRET_KEY: unsetIfEmpty(z.string().min(32)),
  // CoinGecko API: a Pro/Analyst key goes to pro-api.coingecko.com, a Demo key to api.coingecko.com
  COINGECKO_API_KEY: unsetIfEmpty(z.string().min(10)),
  COINGECKO_API_PLAN: z.enum(['pro', 'demo']).default('pro'),
  // DeepSeek (OpenAI-compatible) for plain-English segment rules and AI token labels; unset = both unavailable
  DEEPSEEK_API_KEY: unsetIfEmpty(z.string().min(10)),
  DEEPSEEK_MODEL: z.string().default('deepseek-chat'),
  // analytics: the nightly run (UTC HH:MM, or off) and how many tracked wallets to keep
  ANALYTICS_DAILY_AT: z.string().regex(/^(off|([01]\d|2[0-3]):[0-5]\d)$/).default('03:10'),
  ANALYTICS_TRACKED_TARGET: z.coerce.number().int().min(0).max(5000).default(200),
  // one shared admin password, like the analytics panel's: signs in as the first ADMIN_EMAILS address.
  // Shorter than 16 characters = the password sign-in stays closed.
  ADMIN_PASSWORD: z.string().min(12).optional(),
  // a second password for hackathon judges: signs in a read-only console account (views, analysis, draft preview;
  // nothing that saves, publishes or moves money). Shorter than 16 characters or unset = off.
  JURY_PASSWORD: unsetIfEmpty(z.string().min(12)),
  // lets the analytics panel (which has its own admin login) call /admin/* on the user's behalf; unset = off
  INTERNAL_ADMIN_TOKEN: z.string().min(32).optional(),
  // built admin console (apps/admin), served at /console/ when this folder exists
  CONSOLE_DIR: z.string().optional(),
  // emails (comma-separated) allowed to use /admin; matched against the signed-in Google/Apple email
  ADMIN_EMAILS: z.string().default(''),
  SIWE_DOMAIN: z.string().default('finorbit.app'),
  // reward steps: the Telegram bot (token, @username, secret the webhook must send) and twitterapi.io; unset = that check is unavailable
  TELEGRAM_BOT_TOKEN: z.string().min(20).optional(),
  TELEGRAM_BOT_USERNAME: z.string().min(3).optional(),
  TELEGRAM_WEBHOOK_SECRET: z.string().min(16).optional(),
  TWITTERAPI_KEY: z.string().min(10).optional(),
  // "Sign in with X" (OAuth 1.0a) links a person's X account: the X app's Consumer Keys (API Key and Secret).
  // Either unset = X linking is unavailable. The follow check still goes through TWITTERAPI_KEY.
  X_API_KEY: unsetIfEmpty(z.string().min(1)),
  X_API_SECRET: unsetIfEmpty(z.string().min(1)),
  // no longer used (the OAuth 2.0 client of before); still accepted so an env that sends them keeps starting
  X_CLIENT_ID: unsetIfEmpty(z.string()),
  X_CLIENT_SECRET: unsetIfEmpty(z.string()),
  // where X sends the browser back (oauth_callback); must match a callback URL of the X app exactly. Default: PUBLIC_API_URL + /social/x/callback
  X_REDIRECT_URI: unsetIfEmpty(z.string().url()),
  // the web app's public origin: after linking X the browser is sent back here, and only here
  APP_URL: z.string().url().default('https://finorbit.app'),
  // encrypts exchange API keys at rest (32+ random characters); unset = exchange connections are unavailable. Changing it makes stored keys unreadable.
  EXCHANGE_KEY_SECRET: z.string().min(32).optional(),
  PUBLIC_API_URL: z.string().url().default('https://api.finorbit.app'),
  // small on purpose: more connections than cores makes Postgres slower, not faster
  DB_POOL_MAX: z.coerce.number().int().positive().default(5),
  DB_STATEMENT_TIMEOUT_MS: z.coerce.number().int().positive().default(2000),
  })
  .refine((env) => !(env.APP_ENV === 'production' && env.DEV_LOGIN_SECRET), {
    path: ['DEV_LOGIN_SECRET'],
    message: 'must not be set in production',
  })
  .refine((env) => !(env.APP_ENV === 'production' && env.DEMO_LOGIN === 'true'), {
    path: ['DEMO_LOGIN'],
    message: 'must not be enabled in production',
  })
  .refine((env) => !(env.APP_ENV === 'production' && !env.TURNSTILE_SECRET), {
    path: ['TURNSTILE_SECRET'],
    message: 'required in production',
  });

/** Hostnames a captcha token is accepted from: TURNSTILE_HOSTNAMES, else the hosts of CORS_ORIGINS. */
export function captchaHostnames(env: Pick<Env, 'TURNSTILE_HOSTNAMES' | 'CORS_ORIGINS'>): string[] {
  const list = env.TURNSTILE_HOSTNAMES ?? env.CORS_ORIGINS.split(',').map((o) => { try { return new URL(o.trim()).hostname; } catch { return ''; } }).join(',');
  return list.split(',').map((h) => h.trim().toLowerCase()).filter(Boolean);
}

export type Env = z.infer<typeof EnvSchema>;

/** Refuses to start on bad configuration. The error names the variables, never their values. */
export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  const result = EnvSchema.safeParse(source);
  if (result.success) return result.data;
  const fields = result.error.issues.map((issue) => issue.path.join('.'));
  throw new Error(`invalid environment: ${[...new Set(fields)].join(', ')}`);
}

export const ENV = Symbol('ENV');
