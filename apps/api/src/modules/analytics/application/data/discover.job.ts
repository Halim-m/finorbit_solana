import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { ENV, type Env } from '../../../../shared/config/env.js';
import { ANALYTICS_STORE, type AnalyticsStore } from '../../ports/data/analytics-store.js';
import { JobRegistry, type AnalyticsJob, type JobContext } from '../jobs.js';
import { Population } from './population.js';

/** Tops the tracked population up to ANALYTICS_TRACKED_TARGET people (bots do not count). */
@Injectable()
export class DiscoverJob implements AnalyticsJob, OnModuleInit {
  readonly key = 'discover';
  readonly title = 'Find tracked wallets';
  readonly about = 'Tops the tracked population up to its target with wallets that look like people: active traders of trending pools (bots left out), top traders and top holders of the live campaigns\' tokens and of JUP, BONK, WIF, POPCAT, RAY, PYTH and JTO.';

  constructor(
    private readonly registry: JobRegistry,
    private readonly population: Population,
    @Inject(ANALYTICS_STORE) private readonly store: AnalyticsStore,
    @Inject(ENV) private readonly env: Env,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async run(ctx: JobContext): Promise<void> {
    const target = this.env.ANALYTICS_TRACKED_TARGET;
    const before = await this.store.trackedPeopleCount();
    Object.assign(ctx.stats, { target, before, added: 0 });
    if (before >= target) {
      ctx.log(`${before} tracked people, target ${target}: nothing to add`);
      return;
    }
    const picked = await this.population.discover(target - before, (line) => ctx.log(line));
    const added = await this.store.addTracked(picked);
    const bySource: Record<string, number> = {};
    for (const c of picked) bySource[c.source] = (bySource[c.source] ?? 0) + 1;
    Object.assign(ctx.stats, { added, found: bySource });
    ctx.log(`added ${added} tracked people (${Object.entries(bySource).map(([k, v]) => `${v} ${k.replace('_', ' ')}`).join(', ') || 'none found'}); now ${before + added} of ${target}`);
  }
}
