import { Inject, Injectable, Logger, OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import type { JobList, JobRun } from '@finscope/contracts';
import { ENV, type Env } from '../../../../shared/config/env.js';
import { CLOCK, type Clock } from '../../../../shared/kernel/clock.js';
import { DomainError } from '../../../../shared/kernel/domain-error.js';
import { RunLog, dailySetting, nextDailyAt } from '../../domain/data/schedule.js';
import { JOB_RUN_STORE, type JobRunRecord, type JobRunStore } from '../../ports/data/job-run-store.js';
import { DAILY_ORDER, JobRegistry, type JobContext } from '../jobs.js';

export const DAILY_JOB = 'daily';
const PROGRESS_MS = 5_000;

/** An error for a log line: the database's own reason rather than the query it refused (drizzle puts it in `cause`). */
export function errorText(e: unknown): string {
  const cause = (e as { cause?: unknown } | null)?.cause;
  const text = e instanceof Error ? (cause instanceof Error && e.message.startsWith('Failed query') ? `database: ${cause.message}` : e.message) : String(e);
  return text.slice(0, 500);
}

/** The context a running job gets: its log, its stats, and whether it was asked to stop. */
class RunContext implements JobContext {
  readonly stats: Record<string, unknown> = {};
  private stopped = false;

  constructor(
    readonly trigger: JobRunRecord['trigger'],
    private readonly write: (line: string) => void,
    private readonly parentCancelled: () => boolean = () => false,
  ) {}

  log(line: string): void {
    this.write(line);
  }

  get cancelled(): boolean {
    return this.stopped || this.parentCancelled();
  }

  cancel(): void {
    this.stopped = true;
  }
}

export function runView(r: JobRunRecord): JobRun {
  return {
    id: r.id, key: r.key, trigger: r.trigger, status: r.status, startedAt: r.startedAt.toISOString(), finishedAt: r.finishedAt?.toISOString() ?? null,
    stats: r.stats, log: r.log,
  };
}

/**
 * Runs analytics jobs one at a time across every process (a Postgres advisory lock), records each run with its stats
 * and a log of about 20 KB, and owns the `daily` job: the nightly order, each step recorded under its own key too, a
 * failed step logged and the rest run anyway.
 */
@Injectable()
export class JobRunner implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger('AnalyticsJobs');
  private active: { key: string; context: RunContext; done: Promise<JobRunRecord> } | null = null;
  private starting = false;

  constructor(
    private readonly registry: JobRegistry,
    @Inject(JOB_RUN_STORE) private readonly store: JobRunStore,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(ENV) private readonly env: Env,
  ) {}

  onModuleInit(): void {
    this.registry.register({
      key: DAILY_JOB,
      title: 'Nightly run',
      about: `Runs the nightly jobs in order (${DAILY_ORDER.join(', ')}); a job no part of the app registered is skipped, a failed one is logged and the rest still run.`,
      run: (ctx) => this.runDaily(ctx as RunContext),
    });
  }

  async onApplicationShutdown(): Promise<void> {
    const active = this.active;
    if (!active) return;
    active.context.cancel();
    await Promise.race([active.done, new Promise((resolve) => setTimeout(resolve, 5_000).unref())]);
  }

  /** When the nightly run is next due; null when ANALYTICS_DAILY_AT is off (always off in tests). */
  nextDailyAt(): Date | null {
    return nextDailyAt(dailySetting(this.env.APP_ENV, this.env.ANALYTICS_DAILY_AT), this.clock.now());
  }

  async list(): Promise<JobList> {
    let latest = await this.store.latestPerKey();
    let running = this.active?.key ?? null;
    if (!running && !this.starting) {
      const open = await this.store.running();
      if (open) {
        // another process runs it, or one died while running it: whoever holds the lock tells
        if (await this.store.tryLock()) {
          try {
            await this.store.closeInterrupted(this.clock.now());
          } finally {
            await this.store.unlock();
          }
          latest = await this.store.latestPerKey();
        } else running = open.key;
      }
    }
    const jobs = this.registry.list().sort((a, b) => Number(b.key === DAILY_JOB) - Number(a.key === DAILY_JOB));
    return {
      jobs: jobs.map((j) => {
        const run = latest.get(j.key);
        return { key: j.key, title: j.title, about: j.about, lastRun: run ? runView(run) : null };
      }),
      running,
      nextDailyAt: this.nextDailyAt()?.toISOString() ?? null,
    };
  }

  /** Starts a job and returns its run as soon as it is recorded; the work goes on in the background. */
  async start(key: string, trigger: JobRunRecord['trigger']): Promise<JobRunRecord> {
    return (await this.launch(key, trigger)).run;
  }

  /** Runs a job to its end and returns the finished run (the schedule, tests and other modules). */
  async run(key: string, trigger: JobRunRecord['trigger']): Promise<JobRunRecord> {
    return (await this.launch(key, trigger)).done;
  }

  private async launch(key: string, trigger: JobRunRecord['trigger']): Promise<{ run: JobRunRecord; done: Promise<JobRunRecord> }> {
    const job = this.registry.get(key);
    if (!job) throw new DomainError('not_found', 'job_not_found');
    if (this.active || this.starting) throw new DomainError('conflict', 'job_running');
    this.starting = true;
    let run: JobRunRecord;
    try {
      if (!(await this.store.tryLock())) throw new DomainError('conflict', 'job_running');
      try {
        await this.store.closeInterrupted(this.clock.now());
        run = await this.store.begin(key, trigger, this.clock.now());
      } catch (e) {
        await this.store.unlock();
        throw e;
      }
    } finally {
      this.starting = false;
    }

    const log = new RunLog();
    const context = new RunContext(trigger, (line) => log.add(line, this.clock.now()));
    const beat = setInterval(() => {
      this.store.progress(run.id, context.stats, log.text()).catch((e: Error) => this.logger.warn(`progress not saved: ${e.message}`));
    }, PROGRESS_MS);
    beat.unref();

    let release!: () => void;
    const ready = new Promise<void>((resolve) => (release = resolve));
    const done = (async (): Promise<JobRunRecord> => {
      await ready;
      let status: 'ok' | 'error' = 'ok';
      try {
        await job.run(context);
        if (context.cancelled) log.add('stopped before the end (the app is shutting down)', this.clock.now());
      } catch (e) {
        status = 'error';
        context.stats['error'] = errorText(e);
        log.add(`failed: ${errorText(e)}`, this.clock.now());
        this.logger.warn(`${key} failed: ${errorText(e)}`);
      } finally {
        clearInterval(beat);
      }
      const outcome = { status, stats: context.stats, log: log.text(), at: this.clock.now() };
      const finished = await this.store.finish(run.id, outcome).catch((e: Error) => {
        this.logger.warn(`run ${run.id} not recorded: ${e.message}`);
        return { ...run, ...outcome, finishedAt: outcome.at };
      });
      this.active = null;
      await this.store.unlock();
      return finished;
    })();
    this.active = { key, context, done };
    release();
    return { run, done };
  }

  /** The nightly order, inside the `daily` run. Each step is also recorded under its own key, so its last run shows. */
  private async runDaily(ctx: RunContext): Promise<void> {
    const steps: Record<string, unknown>[] = [];
    ctx.stats['steps'] = steps;
    for (const key of DAILY_ORDER) {
      const job = this.registry.get(key);
      if (!job) {
        steps.push({ key, status: 'skipped' });
        continue;
      }
      if (ctx.cancelled) {
        steps.push({ key, status: 'cancelled' });
        continue;
      }
      ctx.log(`— ${job.title}`);
      const started = this.clock.now();
      const own = await this.store.begin(key, ctx.trigger, started);
      const log = new RunLog();
      const step = new RunContext(ctx.trigger, (line) => {
        log.add(line, this.clock.now());
        ctx.log(line);
      }, () => ctx.cancelled);
      let status: 'ok' | 'error' = 'ok';
      try {
        await job.run(step);
      } catch (e) {
        status = 'error';
        step.stats['error'] = errorText(e);
        log.add(`failed: ${errorText(e)}`, this.clock.now());
        ctx.log(`${job.title} failed: ${errorText(e)}`);
      }
      const at = this.clock.now();
      await this.store.finish(own.id, { status, stats: step.stats, log: log.text(), at }).catch((e: Error) => this.logger.warn(`step not recorded: ${e.message}`));
      steps.push({ key, status, seconds: Math.round((at.getTime() - started.getTime()) / 1000), stats: step.stats });
    }
    const failed = steps.filter((s) => s['status'] === 'error').map((s) => String(s['key']));
    if (failed.length) throw new Error(`${failed.length} of ${steps.filter((s) => s['status'] !== 'skipped').length} steps failed: ${failed.join(', ')}`);
  }
}
