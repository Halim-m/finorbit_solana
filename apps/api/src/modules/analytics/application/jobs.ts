import { Injectable } from '@nestjs/common';

/** What a job reports while it runs: lines go to the run's log (kept short), stats are shown in the console. */
export interface JobContext {
  log(line: string): void;
  stats: Record<string, unknown>;
  /** true once someone asked the run to stop (the job should finish its current step and return) */
  readonly cancelled: boolean;
}

/** An analytics job. The console (System page), the nightly schedule and tests run it through the JobRunner. */
export interface AnalyticsJob {
  readonly key: string;
  readonly title: string;
  readonly about: string;
  run(ctx: JobContext): Promise<void>;
}

/**
 * The nightly order. A key no module registered is skipped, so each part of the analytics adds its own jobs:
 * mirror app accounts and their wallets, find tracked wallets, sync them from CoinGecko, refresh tokens, label the
 * rest with AI, take the daily holdings close, rebuild metrics, then feed the app (profile summaries, leaderboards,
 * hold-token task checks).
 */
export const DAILY_ORDER = [
  'sync-owners', 'discover', 'sync-wallets', 'tokens', 'ai-tokens', 'snapshot', 'metrics', 'profiles', 'leaderboards', 'tasks',
] as const;

/** Where jobs are registered: each provider that owns a job calls `register` in its constructor or onModuleInit. */
@Injectable()
export class JobRegistry {
  private readonly jobs = new Map<string, AnalyticsJob>();

  register(job: AnalyticsJob): void {
    if (this.jobs.has(job.key)) throw new Error(`job registered twice: ${job.key}`);
    this.jobs.set(job.key, job);
  }

  get(key: string): AnalyticsJob | undefined {
    return this.jobs.get(key);
  }

  /** Registered jobs, nightly ones in their order first. */
  list(): AnalyticsJob[] {
    const order = new Map<string, number>(DAILY_ORDER.map((k, i) => [k, i]));
    return [...this.jobs.values()].sort((a, b) => (order.get(a.key) ?? 99) - (order.get(b.key) ?? 99) || a.key.localeCompare(b.key));
  }
}
