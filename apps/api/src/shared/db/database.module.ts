import { Global, Inject, Logger, Module, OnApplicationShutdown } from '@nestjs/common';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { ENV, type Env } from '../config/env.js';
import { TRANSACTOR } from '../kernel/transactor.js';
import { DB, POOL } from './tokens.js';
import { DbContext, DrizzleTransactor } from './transaction-context.js';

export { DB, POOL, type Database } from './tokens.js';

@Global()
@Module({
  providers: [
    {
      provide: POOL,
      inject: [ENV],
      useFactory: (env: Env) => {
        const pool = new Pool({
          connectionString: env.DATABASE_URL,
          max: env.DB_POOL_MAX,
          statement_timeout: env.DB_STATEMENT_TIMEOUT_MS,
          connectionTimeoutMillis: 3000,
        });
        // an idle connection dropped by the server emits 'error'; unhandled, it kills the process
        pool.on('error', (error) => new Logger('Database').warn(`idle connection lost: ${error.message}`));
        return pool;
      },
    },
    {
      provide: DB,
      inject: [POOL],
      useFactory: (pool: Pool) => drizzle({ client: pool, casing: 'snake_case' }),
    },
    DbContext,
    { provide: TRANSACTOR, useClass: DrizzleTransactor },
  ],
  exports: [POOL, DB, DbContext, TRANSACTOR],
})
export class DatabaseModule implements OnApplicationShutdown {
  constructor(@Inject(POOL) private readonly pool: Pool) {}

  async onApplicationShutdown(): Promise<void> {
    await this.pool.end();
  }
}
