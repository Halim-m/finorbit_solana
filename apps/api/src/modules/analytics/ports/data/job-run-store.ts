/** A recorded job run (analytics_job_runs). */
export interface JobRunRecord {
  id: number;
  key: string;
  trigger: 'schedule' | 'manual';
  status: 'running' | 'ok' | 'error';
  startedAt: Date;
  finishedAt: Date | null;
  stats: Record<string, unknown>;
  log: string;
}

/**
 * Where job runs are kept, and the lock that lets one job run at a time across every process (a Postgres advisory
 * lock, held on its own connection for as long as the job runs).
 */
export interface JobRunStore {
  /** Takes the lock; false when another run holds it. */
  tryLock(): Promise<boolean>;
  unlock(): Promise<void>;
  /** Runs left 'running' by a process that died: recorded as failed. Only call while holding the lock. */
  closeInterrupted(at: Date): Promise<number>;
  begin(key: string, trigger: JobRunRecord['trigger'], at: Date): Promise<JobRunRecord>;
  /** Progress while it runs (stats and log so far). */
  progress(id: number, stats: Record<string, unknown>, log: string): Promise<void>;
  finish(id: number, outcome: { status: 'ok' | 'error'; stats: Record<string, unknown>; log: string; at: Date }): Promise<JobRunRecord>;
  latestPerKey(): Promise<Map<string, JobRunRecord>>;
  running(): Promise<JobRunRecord | null>;
  get(id: number): Promise<JobRunRecord | null>;
}

export const JOB_RUN_STORE = Symbol('JobRunStore');
