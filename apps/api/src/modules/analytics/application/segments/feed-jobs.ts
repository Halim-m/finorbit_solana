import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import type { ProfileSummary } from '@finscope/contracts';
import { CLOCK, type Clock } from '../../../../shared/kernel/clock.js';
import { CampaignCatalog, phaseOf, type Campaign } from '../../../campaigns/index.js';
import { Boards } from '../../../leaderboards/index.js';
import { ProfileService } from '../../../profile/index.js';
import { Tasks } from '../../../tasks/index.js';
import { type Explained, explain } from '../../domain/segments/explain.js';
import { buildSummary, type Suggestion, suggestion } from '../../domain/segments/profile-summary.js';
import { parseField } from '../../domain/segments/query-text.js';
import { conditions, type Group, parseRule, RuleError, valueKey } from '../../domain/segments/rule.js';
import { buildTimeline, lastMonths } from '../../domain/segments/timeline.js';
import { type MetricRef, PEOPLE_STORE, type PeopleStore } from '../../ports/segments/people-store.js';
import { type AnalyticsJob, type JobContext, JobRegistry } from '../jobs.js';

/** Summaries written per call. */
export const SUMMARY_BATCH = 200;
/** How many scores a metric board keeps. */
export const TOP_SCORES = 500;

/** A board's metric ('txtype.tx_count|swap', or the text form 'txtype[swap].tx_count') as the number it ranks by; a
 *  metric that is unknown or not a "more is more" number (an enum, a date) is refused with a RuleError. */
export function boardMetric(key: string): MetricRef {
  const [metric, param] = parseField(key);
  const [found] = conditions(parseRule({ op: 'and', rules: [{ metric, param, cmp: '>=', value: 0 }] }));
  return { metric: found!.condition.metric, param: found!.condition.param };
}

interface SegmentCampaign {
  readonly id: number;
  readonly rules: Group[];
  readonly listed: ReadonlySet<number>;
}

/**
 * "My profile" in the app (job `profiles`): every app account the analytics knows gets a summary of ranges and ratios,
 * its last twelve months, and suggestions: for each open segment campaign it is not on the list of, the easiest unmet
 * condition of its tiers. Written through the profile module.
 */
@Injectable()
export class ProfilesJob implements AnalyticsJob, OnModuleInit {
  readonly key = 'profiles';
  readonly title = 'Profile summaries';
  readonly about = "Writes every app account's profile summary (ranges, tags, 12-month timeline) and campaign suggestions";
  constructor(
    private readonly registry: JobRegistry,
    @Inject(PEOPLE_STORE) private readonly store: PeopleStore,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly campaigns: CampaignCatalog,
    private readonly profiles: ProfileService,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async run(ctx: JobContext): Promise<void> {
    const people = await this.store.appPeople();
    const now = this.clock.now();
    const open = await this.segmentCampaigns(now, ctx);
    let written = 0;
    for (let i = 0; i < people.length && !ctx.cancelled; i += SUMMARY_BATCH) {
      const batch = people.slice(i, i + SUMMARY_BATCH);
      const ids = batch.map((p) => p.personId);
      const inputs = await this.store.profileInputs(ids, lastMonths(now)[0]!);
      const hints = await this.suggestions(batch, open);
      const items = batch.map(({ personId, userId }) => {
        const input = inputs.get(personId) ?? { metrics: null, heldByCategory: {}, months: [] };
        const summary = buildSummary(input.metrics, input.heldByCategory, hints.get(personId) ?? [], now, buildTimeline(input.months, now));
        return { userId, summary: summary as ProfileSummary };
      });
      await this.profiles.put({ items });
      written += items.length;
    }
    ctx.stats.written = written;
    ctx.stats.campaigns = open.length;
    ctx.log(`profiles: ${written} summaries written, ${open.length} open segment campaigns for suggestions`);
  }

  /** Published segment campaigns that have not closed, with their tier rules and who is already on the list. */
  private async segmentCampaigns(now: Date, ctx: JobContext): Promise<SegmentCampaign[]> {
    const out: SegmentCampaign[] = [];
    const live = (await this.campaigns.live()) as Omit<Campaign, 'questions'>[];
    for (const c of live) {
      if (c.status !== 'published' || c.eligibility !== 'segment' || phaseOf(c as Campaign, now) === 'closed') continue;
      try {
        const rules = c.tiers.flatMap((t) => (t.rule ? [parseRule(t.rule)] : [])).filter((r) => conditions(r).length > 0);
        if (rules.length) out.push({ id: c.id, rules, listed: new Set(await this.campaigns.eligibleAccounts(c.id)) });
      } catch (error) {
        if (!(error instanceof RuleError)) throw error;
        ctx.log(`campaign ${c.id}: a tier rule no longer parses, no suggestions from it (${error.message})`);
      }
    }
    return out;
  }

  /** person id -> one suggestion per open campaign the account is not on the list of. */
  private async suggestions(batch: readonly { personId: number; userId: number }[], open: readonly SegmentCampaign[]): Promise<Map<number, Suggestion[]>> {
    const out = new Map<number, Suggestion[]>();
    for (const campaign of open) {
      const people = batch.filter((p) => !campaign.listed.has(p.userId));
      if (!people.length) continue;
      const trees = new Map<number, Explained[]>(people.map((p) => [p.personId, []]));
      for (const rule of campaign.rules) {
        const found = conditions(rule);
        const values = await this.store.values(people.map((p) => p.personId), found.map(({ condition, window, asOf }) => ({ ...condition, window, asOf })));
        for (const p of people) {
          const mine = values.get(p.personId) ?? [];
          trees.get(p.personId)!.push(explain(rule, new Map(found.map(({ condition, window, asOf }, i) => [valueKey(condition, { window, asOf }), mine[i]]))));
        }
      }
      for (const p of people) {
        const hint = suggestion(campaign.id, trees.get(p.personId)!);
        if (hint) out.set(p.personId, [...(out.get(p.personId) ?? []), hint]);
      }
    }
    return out;
  }
}

/** Metric leaderboards (job `leaderboards`): each enabled metric board gets the top app accounts by its catalog
 *  metric, written through the leaderboards module. */
@Injectable()
export class LeaderboardsJob implements AnalyticsJob, OnModuleInit {
  readonly key = 'leaderboards';
  readonly title = 'Leaderboards';
  readonly about = `Fills every metric leaderboard with the top ${TOP_SCORES} app accounts by its metric`;

  constructor(
    private readonly registry: JobRegistry,
    @Inject(PEOPLE_STORE) private readonly store: PeopleStore,
    private readonly boards: Boards,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async run(ctx: JobContext): Promise<void> {
    const metricBoards = (await this.boards.list(true)).boards.filter((b) => b.kind === 'metric' && b.metric);
    const people = await this.store.appPeople();
    const userOf = new Map(people.map((p) => [p.personId, p.userId]));
    let written = 0;
    for (const board of metricBoards) {
      if (ctx.cancelled) break;
      let ref: MetricRef;
      try {
        ref = boardMetric(board.metric!);
      } catch (error) {
        if (!(error instanceof RuleError)) throw error;
        ctx.log(`board ${board.key}: unusable metric '${board.metric}' (${error.message})`);
        continue;
      }
      const values = await this.store.values([...userOf.keys()], [ref]);
      const scores = [...values]
        .map(([personId, [v]]) => ({ userId: userOf.get(personId)!, score: Number(v) }))
        .filter((s) => Number.isFinite(s.score) && s.score > 0)
        .sort((a, b) => b.score - a.score || a.userId - b.userId)
        .slice(0, TOP_SCORES);
      await this.boards.putScores(board.id, { scores });
      ctx.log(`board ${board.key} (${board.metric}): ${scores.length} scores of ${people.length} app accounts`);
      written += 1;
    }
    ctx.stats.boards = written;
  }
}

/** The hold-token task check (job `tasks`), the same as POST /admin/tasks/check. */
@Injectable()
export class TasksJob implements AnalyticsJob, OnModuleInit {
  readonly key = 'tasks';
  readonly title = 'Task checks';
  readonly about = 'Re-checks everyone holding a token for an extra task (Solana RPC)';

  constructor(
    private readonly registry: JobRegistry,
    private readonly tasks: Tasks,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async run(ctx: JobContext): Promise<void> {
    const s = await this.tasks.checkAll();
    Object.assign(ctx.stats, s);
    ctx.log(`tasks: ${s.checked} checked, ${s.completed} completed, ${s.broken} broken, ${s.failed} unreadable`);
  }
}
