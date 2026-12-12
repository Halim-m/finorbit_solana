import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { CLOCK, type Clock } from '../../../../shared/kernel/clock.js';
import { buildPersonFacts } from '../../domain/data/person-metrics.js';
import { ANALYTICS_STORE, type AnalyticsStore } from '../../ports/data/analytics-store.js';
import { JobRegistry, type AnalyticsJob, type JobContext } from '../jobs.js';
import { eachLimit } from './each.js';
import { errorText } from './job-runner.js';

/** people measured at once (each holds a database connection while it is written) */
const CONCURRENCY = 3;

/**
 * Rebuilds everyone's daily facts (analytics_token_days, analytics_activity_days) and metrics with scores
 * (analytics_person_metrics) from the stored trades, transfers, latest holdings and PnL. A tracked person whose every
 * wallet is a bot is not measured: no metrics row means not in the population.
 */
@Injectable()
export class MetricsJob implements AnalyticsJob, OnModuleInit {
  readonly key = 'metrics';
  readonly title = 'Rebuild metrics';
  readonly about = 'Rebuilds the daily facts per person, token, transaction type and DEX, and every person\'s metrics and scores (portfolio, volume, activity, PnL, holder/trader/recency/DeFi/degen/airdrop/low-value/bot).';

  constructor(
    private readonly registry: JobRegistry,
    @Inject(ANALYTICS_STORE) private readonly store: AnalyticsStore,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async run(ctx: JobContext): Promise<void> {
    const now = this.clock.now();
    const people = await this.store.peopleToMeasure();
    const tokens = await this.store.tokenFacts();
    const stats = { people: people.length, measured: 0, skipped: 0, errors: 0, dropped: 0 };
    ctx.stats['metrics'] = stats;
    const measured: number[] = [];
    const toMeasure = people.filter((p) => p.kind === 'app' || p.liveWallets > 0);
    stats.skipped = people.length - toMeasure.length;
    await eachLimit(toMeasure, CONCURRENCY, async (p) => {
      try {
        const inputs = await this.store.personInputs(p.personId);
        const facts = buildPersonFacts({ now, walletCount: p.walletCount, firstSeenAt: p.firstSeenAt, ...inputs, token: (mint) => tokens.get(mint) });
        await this.store.writePersonFacts(p.personId, facts, now);
        measured.push(p.personId);
        stats.measured += 1;
      } catch (e) {
        stats.errors += 1;
        ctx.log(`person ${p.personId}: ${errorText(e)}`);
      }
    }, () => ctx.cancelled);
    if (!ctx.cancelled && !stats.errors) stats.dropped = await this.store.dropUnmeasured(measured);
    ctx.log(`${stats.measured} people measured, ${stats.skipped} not (tracked bots), ${stats.errors} errors; ${stats.dropped} stale rows dropped`);
  }
}
