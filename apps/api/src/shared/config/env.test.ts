import { describe, expect, it } from 'vitest';
import { loadEnv } from './env.js';

describe('loadEnv', () => {
  it('applies defaults to a minimal environment', () => {
    const env = loadEnv({ APP_ENV: 'test', DATABASE_URL: 'postgres://x', APP_JWT_SECRET: 'x'.repeat(32) });
    expect(env).toMatchObject({ PORT: 8000, DB_POOL_MAX: 5, LOG_LEVEL: 'info' });
  });

  it('names what is wrong without echoing any value', () => {
    const load = () => loadEnv({ APP_ENV: 'staging', DATABASE_URL: '', PORT: 'secret-looking' });
    expect(load).toThrow('invalid environment: APP_ENV, PORT, DATABASE_URL, APP_JWT_SECRET');
    expect(load).not.toThrow(/secret-looking/);
  });
});
