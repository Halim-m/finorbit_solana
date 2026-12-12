import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { runMigrations } from '../src/migrate.js';

/** A real Postgres (same major as production) with the real migrations applied. */
export default async function setup({ provide }: { provide: (k: 'databaseUrl', v: string) => void }) {
  const container = await new PostgreSqlContainer('postgres:16-alpine').start();
  const url = container.getConnectionUri();
  await runMigrations(url);
  provide('databaseUrl', url);
  return () => container.stop();
}

declare module 'vitest' {
  export interface ProvidedContext {
    databaseUrl: string;
  }
}
