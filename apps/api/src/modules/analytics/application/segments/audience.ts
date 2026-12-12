import { Inject, Injectable, Logger } from '@nestjs/common';
import type { AudiencePreview, AudiencePreviewBody } from '@finscope/contracts';
import type { z } from 'zod';
import { CLOCK, type Clock } from '../../../../shared/kernel/clock.js';
import { DomainError } from '../../../../shared/kernel/domain-error.js';
import type { CampaignAudience } from '../../../campaigns/index.js';
import { fromMicros, toMicros } from '../../domain/segments/money.js';
import { type Group, parseRule, RuleError } from '../../domain/segments/rule.js';
import { PEOPLE_STORE, type PeopleStore } from '../../ports/segments/people-store.js';
import { JobRunner } from '../data/job-runner.js';
import { asContract, ruleInvalid, Segments } from './segments.js';

type PreviewInput = z.infer<typeof AudiencePreviewBody>;

export const SAMPLE_SIZE = 5;
/** Metrics older than this are rebuilt before a segment campaign's list is cut. */
export const FRESH_FOR_MS = 60 * 60 * 1000;

/**
 * Campaign audiences from segment rules: the preview the campaign editor shows while tiers are edited, and the
 * assignment the campaigns module freezes at publish (through its CAMPAIGN_AUDIENCE port, which this class
 * implements). A person lands in the first tier whose rule they match; only app accounts are ever assigned, tracked
 * wallets show how big the audience is in the wider Solana population.
 */
@Injectable()
export class Audiences implements CampaignAudience {
  private readonly logger = new Logger('Audiences');

  constructor(
    @Inject(PEOPLE_STORE) private readonly store: PeopleStore,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly segments: Segments,
    private readonly jobs: JobRunner,
  ) {}

  /** Who each tier reaches: everyone and app accounts, the places app accounts could take, budgets, a few samples. */
  async preview(body: PreviewInput): Promise<AudiencePreview> {
    const rules = body.tiers.map((t, tier) => (t.rule ? this.tierRule(t.rule, tier) : null));
    const rewards = body.tiers.map((t, tier) => {
      const micros = toMicros(t.rewardPerUser);
      if (micros === null) throw new DomainError('invalid', 'reward_invalid', { tier });
      return micros;
    });
    const [{ population, tiers: counts }, samples] = await Promise.all([this.store.tierCounts(rules), this.store.tierSamples(rules, SAMPLE_SIZE)]);
    const labels = await this.segments.labels(samples.map((s) => s.person));
    let maxBudget = 0n;
    const eligible = { people: 0, appUsers: 0 };
    const tiers = body.tiers.map((t, i) => {
      const matched = counts.find((c) => c.tier === i) ?? { people: 0, appUsers: 0 };
      eligible.people += matched.people;
      eligible.appUsers += matched.appUsers;
      // only app accounts are frozen into the list, and no more than the tier's places can win
      const slots = Math.min(matched.appUsers, Math.max(0, t.maxWinners));
      const budget = rewards[i]! * BigInt(slots);
      maxBudget += budget;
      return {
        name: t.name,
        matchedPeople: matched.people,
        matchedAppUsers: matched.appUsers,
        slots,
        budget: fromMicros(budget),
        sample: samples
          .filter((s) => s.tier === i)
          .map((s) => ({
            personId: s.person.personId,
            label: this.segments.labelOf(s.person, labels),
            kind: s.person.kind,
            volumeUsd365d: s.volumeUsd365d,
            portfolioUsd: s.portfolioUsd,
          })),
      };
    });
    return { population, eligible, maxBudget: fromMicros(maxBudget), tiers };
  }

  private tierRule(raw: unknown, tier: number): Group {
    try {
      return parseRule(raw);
    } catch (error) {
      if (error instanceof RuleError) throw ruleInvalid(error, { tier });
      throw error;
    }
  }

  // ---- CampaignAudience (the campaigns module's port)

  checkRule(rule: unknown): Record<string, unknown> {
    return asContract(this.segments.rule(rule)) as unknown as Record<string, unknown>;
  }

  /**
   * Rebuilds app accounts' metrics when any is missing or older than an hour: the registered `sync-owners` and
   * `metrics` jobs, one after the other. Best effort: while another job runs (the nightly order) or when a job fails,
   * the list is cut from the metrics there are.
   */
  async refresh(): Promise<void> {
    const fresh = await this.store.metricsFreshness();
    const stale = fresh.missing > 0 || fresh.oldest === null || this.clock.now().getTime() - fresh.oldest.getTime() > FRESH_FOR_MS;
    if (!stale || fresh.jobRunning) return;
    // through the runner: under its lock and recorded like any other run (a busy runner just skips the refresh)
    for (const key of ['sync-owners', 'metrics']) {
      try {
        const run = await this.jobs.run(key, 'manual');
        if (run.status !== 'ok') return;
      } catch (error) {
        this.logger.warn(`${key} before a segment publish failed: ${(error as Error).message}`);
        return;
      }
    }
  }

  async assign(rules: readonly Record<string, unknown>[]): Promise<{ userId: number; tierPosition: number }[]> {
    const parsed = rules.map((r, tier) => this.tierRule(r, tier));
    return (await this.store.assign(parsed)).map((a) => ({ userId: a.userId, tierPosition: a.tier }));
  }
}
