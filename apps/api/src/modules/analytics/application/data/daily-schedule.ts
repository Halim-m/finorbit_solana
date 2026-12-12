import { Inject, Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { CLOCK, type Clock } from '../../../../shared/kernel/clock.js';
import { JOB_RUN_STORE, type JobRunStore } from '../../ports/data/job-run-store.js';
import { DAILY_JOB, JobRunner, errorText } from './job-runner.js';

/** Timers are re-armed at least this often: a long sleep can drift, and a clock can be set. */
const MAX_SLEEP_MS = 6 * 3_600_000;
/** another replica started the nightly run this recently: it is not run again */
const RECENT_MS = 60 * 60_000;

/** Starts the nightly run at ANALYTICS_DAILY_AT (UTC), in-process. Off when the setting is `off`, and always in tests. */
@Injectable()
export class DailySchedule implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('AnalyticsSchedule');
  private timer: NodeJS.Timeout | null = null;
  private stopped = false;

  constructor(
    private readonly runner: JobRunner,
    @Inject(JOB_RUN_STORE) private readonly store: JobRunStore,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  onApplicationBootstrap(): void {
    const next = this.runner.nextDailyAt();
    if (next) this.logger.log(`nightly analytics run at ${next.toISOString()}`);
    this.arm();
  }

  onApplicationShutdown(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private arm(): void {
    const due = this.runner.nextDailyAt();
    if (!due || this.stopped) return;
    const wait = Math.min(Math.max(1_000, due.getTime() - this.clock.now().getTime()), MAX_SLEEP_MS);
    this.timer = setTimeout(() => void this.tick(due), wait);
    this.timer.unref();
  }

  private async tick(due: Date): Promise<void> {
    if (this.stopped) return;
    if (this.clock.now().getTime() >= due.getTime()) {
      try {
        const last = (await this.store.latestPerKey()).get(DAILY_JOB);
        if (last && this.clock.now().getTime() - last.startedAt.getTime() < RECENT_MS) {
          this.logger.log('nightly run skipped: it started less than an hour ago (another replica)');
        } else {
          await this.runner.start(DAILY_JOB, 'schedule');
        }
      } catch (e) {
        this.logger.warn(`nightly run not started: ${errorText(e)}`);
      }
    }
    this.arm();
  }
}
