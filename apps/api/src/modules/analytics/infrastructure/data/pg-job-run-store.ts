import { Inject, Injectable, Logger, OnApplicationShutdown } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { Client } from 'pg';
import { ENV, type Env } from '../../../../shared/config/env.js';
import { DB, type Database } from '../../../../shared/db/tokens.js';
import type { JobRunRecord, JobRunStore } from '../../ports/data/job-run-store.js';

/** One advisory lock for every analytics job: whoever holds it runs; everyone else is told "job_running". */
const LOCK = `hashtext('finorbit:analytics-jobs')`;

interface Row {
  id: number;
  key: string;
  trigger: JobRunRecord['trigger'];
  status: JobRunRecord['status'];
  started_at: string | Date;
  finished_at: string | Date | null;
  stats: Record<string, unknown>;
  log: string;
}

const toRecord = (r: Row): JobRunRecord => ({
  id: Number(r.id), key: r.key, trigger: r.trigger, status: r.status, startedAt: new Date(r.started_at),
  finishedAt: r.finished_at ? new Date(r.finished_at) : null, stats: r.stats ?? {}, log: r.log ?? '',
});
const COLUMNS = sql`id, key, trigger, status, started_at, finished_at, stats, log`;

@Injectable()
export class PgJobRunStore implements JobRunStore, OnApplicationShutdown {
  private readonly logger = new Logger('AnalyticsJobs');
  /** the connection that holds the advisory lock while a job runs (its own, so the pool keeps all of its) */
  private holder: Client | null = null;

  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(ENV) private readonly env: Env,
  ) {}

  private async rows(query: ReturnType<typeof sql>): Promise<Row[]> {
    return (await this.db.execute(query)).rows as unknown as Row[];
  }

  async tryLock(): Promise<boolean> {
    if (this.holder) return false;
    const client = new Client({ connectionString: this.env.DATABASE_URL, connectionTimeoutMillis: 3000 });
    client.on('error', (e) => this.logger.warn(`lock connection lost: ${e.message}`));
    await client.connect();
    try {
      const result = await client.query<{ locked: boolean }>(`select pg_try_advisory_lock(${LOCK}) as locked`);
      if (result.rows[0]?.locked) {
        this.holder = client;
        return true;
      }
    } catch (e) {
      this.logger.warn(`lock failed: ${(e as Error).message}`);
    }
    await client.end().catch(() => undefined);
    return false;
  }

  async unlock(): Promise<void> {
    const client = this.holder;
    this.holder = null;
    if (!client) return;
    // closing the connection releases the lock even if the unlock call fails
    await client.query(`select pg_advisory_unlock(${LOCK})`).catch(() => undefined);
    await client.end().catch(() => undefined);
  }

  async onApplicationShutdown(): Promise<void> {
    await this.unlock();
  }

  async closeInterrupted(at: Date): Promise<number> {
    const result = await this.db.execute(sql`
      update core.analytics_job_runs set status = 'error', finished_at = ${at},
        log = log || ${'\n(interrupted: the process running it stopped)'}
      where status = 'running'`);
    return result.rowCount ?? 0;
  }

  async begin(key: string, trigger: JobRunRecord['trigger'], at: Date): Promise<JobRunRecord> {
    const [row] = await this.rows(sql`
      insert into core.analytics_job_runs (key, trigger, status, started_at) values (${key}, ${trigger}, 'running', ${at})
      returning ${COLUMNS}`);
    return toRecord(row!);
  }

  async progress(id: number, stats: Record<string, unknown>, log: string): Promise<void> {
    await this.db.execute(sql`update core.analytics_job_runs set stats = ${JSON.stringify(stats)}::jsonb, log = ${log} where id = ${id} and status = 'running'`);
  }

  async finish(id: number, outcome: { status: 'ok' | 'error'; stats: Record<string, unknown>; log: string; at: Date }): Promise<JobRunRecord> {
    const [row] = await this.rows(sql`
      update core.analytics_job_runs set status = ${outcome.status}, stats = ${JSON.stringify(outcome.stats)}::jsonb, log = ${outcome.log},
        finished_at = ${outcome.at}
      where id = ${id} returning ${COLUMNS}`);
    return toRecord(row!);
  }

  async latestPerKey(): Promise<Map<string, JobRunRecord>> {
    const rows = await this.rows(sql`select distinct on (key) ${COLUMNS} from core.analytics_job_runs order by key, started_at desc, id desc`);
    return new Map(rows.map((r) => [r.key, toRecord(r)]));
  }

  async running(): Promise<JobRunRecord | null> {
    const [row] = await this.rows(sql`select ${COLUMNS} from core.analytics_job_runs where status = 'running' order by started_at, id limit 1`);
    return row ? toRecord(row) : null;
  }

  async get(id: number): Promise<JobRunRecord | null> {
    const [row] = await this.rows(sql`select ${COLUMNS} from core.analytics_job_runs where id = ${id}`);
    return row ? toRecord(row) : null;
  }
}

