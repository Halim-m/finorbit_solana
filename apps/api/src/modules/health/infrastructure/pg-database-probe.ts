import { Inject, Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { POOL } from '../../../shared/db/database.module.js';
import type { DatabaseProbe } from '../ports/database-probe.js';

@Injectable()
export class PgDatabaseProbe implements DatabaseProbe {
  constructor(@Inject(POOL) private readonly pool: Pool) {}

  async isUp(): Promise<boolean> {
    try {
      await this.pool.query('select 1');
      return true;
    } catch {
      return false;
    }
  }
}
