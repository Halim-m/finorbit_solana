import { AsyncLocalStorage } from 'node:async_hooks';
import { Inject, Injectable } from '@nestjs/common';
import type { Transactor } from '../kernel/transactor.js';
import { DB, type Database } from './tokens.js';

const store = new AsyncLocalStorage<Database>();

/** Repositories ask for `current()`; inside `Transactor.run` that is the open transaction. */
@Injectable()
export class DbContext {
  constructor(@Inject(DB) private readonly db: Database) {}

  current(): Database {
    return store.getStore() ?? this.db;
  }
}

@Injectable()
export class DrizzleTransactor implements Transactor {
  constructor(@Inject(DB) private readonly db: Database) {}

  run<T>(work: () => Promise<T>): Promise<T> {
    // nested calls join the transaction already open
    if (store.getStore()) return work();
    return this.db.transaction((tx) => store.run(tx as unknown as Database, work));
  }
}

/** True for a unique-constraint violation, whether pg or drizzle's wrapper threw it. */
export function isUniqueViolation(error: unknown): boolean {
  const code = (e: unknown) => (e as { code?: string } | undefined)?.code;
  return code(error) === '23505' || code((error as { cause?: unknown } | undefined)?.cause) === '23505';
}
