import { z } from 'zod';

/**
 * Analytics of the Solana edition (console only): people (app accounts and wallets tracked through CoinGecko), their
 * metrics from CoinGecko wallet data, the segment rule language, saved segments and the jobs that fill it all.
 * All under /admin/analytics; the jury's read-only account may read and preview, never write.
 */

// ---------- rule language ----------

/** A time window: the last N days (today included, UTC), or a date range (both ends included). */
export const RuleWindow = z.union([
  z.object({ lastDays: z.number().int().min(1).max(3650) }),
  z.object({ from: z.string().date().optional(), to: z.string().date().optional() }),
]);
export type RuleWindow = z.infer<typeof RuleWindow>;

export const RuleValue = z.union([z.number(), z.string(), z.array(z.union([z.string(), z.number()]))]);

/** One condition: a catalog metric (with its family's param, e.g. a category key, a mint, a DEX), compared to a value. */
export const RuleCondition = z.object({
  metric: z.string().min(1).max(80),
  param: z.string().max(80).nullish(),
  cmp: z.string().min(1).max(12),
  value: RuleValue,
  window: RuleWindow.nullish(),
  /** "for the first time within the window": nothing of it before */
  first: z.boolean().nullish(),
  /** read from that day's close (holdings only) */
  asOf: z.string().date().nullish(),
});
export type RuleCondition = z.infer<typeof RuleCondition>;

export interface RuleGroup {
  op: 'and' | 'or';
  negate?: boolean | null | undefined;
  window?: RuleWindow | null | undefined;
  rules: (RuleGroup | RuleCondition)[];
}
/** A group of conditions and groups (depth ≤ 6, ≤ 60 conditions). */
export const RuleGroup: z.ZodType<RuleGroup> = z.object({
  op: z.enum(['and', 'or']),
  negate: z.boolean().nullish(),
  window: RuleWindow.nullish(),
  get rules() {
    return z.array(z.union([RuleGroup, RuleCondition])).max(60);
  },
});
export const SegmentRule = RuleGroup;
export type SegmentRule = RuleGroup;

/** GET /admin/analytics/catalog: everything a rule may filter on. */
export const MetricInfo = z.object({
  key: z.string(), // "portfolio_usd", "category.bought_usd", "token.held_usd"
  label: z.string(),
  group: z.string(),
  type: z.enum(['usd', 'count', 'pct', 'score', 'days', 'date', 'enum', 'list', 'text']),
  desc: z.string(),
  family: z.enum(['category', 'token', 'txtype', 'protocol']).nullable(),
  windowed: z.boolean(),
  firstable: z.boolean(),
  asOf: z.boolean(),
  /** enum metrics: the allowed values */
  values: z.array(z.string()).optional(),
});
export const AnalyticsCatalog = z.object({
  metrics: z.array(MetricInfo),
  ops: z.record(z.string(), z.array(z.string())),
  categories: z.array(z.object({ key: z.string(), label: z.string() })),
  txTypes: z.array(z.string()),
  protocols: z.array(z.string()), // DEXes seen in the data
  sizeBands: z.array(z.string()),
});
export type AnalyticsCatalog = z.infer<typeof AnalyticsCatalog>;

/** POST /admin/analytics/rule/parse and /rule/format: the text form ("portfolio_usd >= 1k AND category[meme].bought_usd > 100 WITHIN 30d"). */
export const RuleParseBody = z.object({ text: z.string().min(1).max(4000) });
export const RuleParseResult = z.object({ rule: SegmentRule, text: z.string() });
export const RuleFormatBody = z.object({ rule: SegmentRule });
export const RuleFormatResult = z.object({ text: z.string() });

// ---------- people ----------

export const PersonRow = z.object({
  personId: z.number().int(),
  kind: z.enum(['app', 'tracked']),
  userId: z.number().int().nullable(),
  label: z.string(), // nickname for app accounts, "JUP top holder" for tracked wallets
  source: z.string(),
  wallets: z.array(z.string()),
  /** the requested columns: catalog keys, family ones written "category[meme].bought_usd" */
  values: z.record(z.string(), z.union([z.number(), z.string(), z.array(z.string()), z.null()])),
});
export type PersonRow = z.infer<typeof PersonRow>;

export const PeopleQueryBody = z.object({
  rule: SegmentRule.nullish(),
  columns: z.array(z.string().max(120)).max(20).default([]),
  sort: z.string().max(120).nullish(),
  dir: z.enum(['asc', 'desc']).default('desc'),
  page: z.number().int().min(1).default(1),
  size: z.number().int().min(1).max(200).default(50),
  q: z.string().max(100).nullish(), // label or wallet address
  scope: z.enum(['all', 'app', 'tracked']).default('all'),
});
export type PeopleQueryBody = z.infer<typeof PeopleQueryBody>;
export const PeopleQueryResult = z.object({ total: z.number().int(), appUsers: z.number().int(), rows: z.array(PersonRow) });
export type PeopleQueryResult = z.infer<typeof PeopleQueryResult>;

/** POST /admin/analytics/people/group: people per value of a field, with the sum and median of a metric. */
export const PeopleGroupBody = z.object({
  rule: SegmentRule.nullish(),
  by: z.string().max(120), // size_band | top_category | top_protocol | source | wallet_count | active_months | category | txtype | protocol
  metric: z.string().max(120).nullish(),
  scope: z.enum(['all', 'app', 'tracked']).default('all'),
});
export const PeopleGroupResult = z.object({
  groups: z.array(z.object({ key: z.string(), people: z.number().int(), sum: z.number().nullable(), median: z.number().nullable() })),
});
export type PeopleGroupResult = z.infer<typeof PeopleGroupResult>;

const StatRow = z.object({
  key: z.string(), // category / tx type / protocol / mint
  label: z.string(),
  txCount: z.number().int(),
  volumeUsd: z.number(),
  txCount365d: z.number().int(),
  volumeUsd365d: z.number(),
});

/** GET /admin/analytics/people/:id */
export const PersonDetail = z.object({
  person: PersonRow.omit({ values: true }),
  metrics: z.record(z.string(), z.union([z.number(), z.string(), z.null()])),
  scores: z.array(z.object({ key: z.string(), label: z.string(), value: z.number(), desc: z.string() })),
  wallets: z.array(z.object({
    address: z.string(), syncStatus: z.string(), syncError: z.string().nullable(), lastSyncedAt: z.string().nullable(), firstSeenAt: z.string().nullable(),
  })),
  /** daily portfolio value from the snapshots, oldest first */
  history: z.array(z.object({ day: z.string(), valueUsd: z.number() })),
  allocation: z.array(z.object({ category: z.string(), valueUsd: z.number() })),
  categories: z.array(z.object({
    category: z.string(), distinctBought: z.number().int(), distinctHeld: z.number().int(), boughtUsd: z.number(), soldUsd: z.number(),
    netInvestedUsd: z.number(), heldUsd: z.number(), buyCount: z.number().int(), sellCount: z.number().int(),
  })),
  txTypes: z.array(StatRow),
  protocols: z.array(StatRow),
  holdings: z.array(z.object({
    mint: z.string(), symbol: z.string(), category: z.string().nullable(), isSpam: z.boolean(), wallet: z.string(),
    amount: z.string(), priceUsd: z.number().nullable(), valueUsd: z.number().nullable(), liquidityUsd: z.number().nullable(),
  })),
  pnl: z.array(z.object({
    mint: z.string(), symbol: z.string(), realizedUsd: z.number().nullable(), unrealizedUsd: z.number().nullable(), buys: z.number().int(), sells: z.number().int(),
  })),
  counterparties: z.array(z.object({ address: z.string(), transfers: z.number().int(), valueUsd: z.number(), lastAt: z.string() })),
});
export type PersonDetail = z.infer<typeof PersonDetail>;

/** GET /admin/analytics/people/:id/trades?page=&type=swap|transfer */
export const PersonActivity = z.object({
  total: z.number().int(),
  rows: z.array(z.object({
    type: z.enum(['swap', 'transfer']), at: z.string(), wallet: z.string(), txHash: z.string(), summary: z.string(),
    valueUsd: z.number().nullable(), protocol: z.string().nullable(),
  })),
});
export type PersonActivity = z.infer<typeof PersonActivity>;

/** POST /admin/analytics/people/:id/explain: does this person match the rule, condition by condition. */
export const ExplainBody = z.object({ rule: SegmentRule });
export const ExplainResult = z.object({
  matches: z.boolean(),
  conditions: z.array(z.object({ text: z.string(), actual: z.union([z.number(), z.string(), z.array(z.string()), z.null()]), pass: z.boolean() })),
});
export type ExplainResult = z.infer<typeof ExplainResult>;

/** POST /admin/analytics/people/track: add wallets to the tracked population (admin only). */
export const TrackBody = z.union([
  z.object({ addresses: z.array(z.string().min(32).max(44)).min(1).max(200), label: z.string().max(80).nullish() }),
  z.object({ source: z.enum(['active_traders', 'top_holders', 'top_traders']), mint: z.string().min(32).max(44).nullish(), limit: z.number().int().min(1).max(100).default(20) }),
]);
export const TrackResult = z.object({ added: z.number().int(), skipped: z.number().int() });

// ---------- segments ----------

export const SegmentInput = z.object({ name: z.string().min(1).max(80), rule: SegmentRule });
export type SegmentInput = z.infer<typeof SegmentInput>;
export const Segment = SegmentInput.extend({
  id: z.number().int(),
  text: z.string(),
  peopleCount: z.number().int().nullable(),
  appUserCount: z.number().int().nullable(),
  updatedAt: z.string(),
});
export type Segment = z.infer<typeof Segment>;
export const SegmentList = z.object({ segments: z.array(Segment) });

// ---------- campaign audience ----------

/**
 * POST /admin/campaigns/:id/audience/preview (and /admin/campaigns/audience/preview for an unsaved draft): who each
 * tier's rule reaches. A person goes into the first tier they match. Only app accounts can be assigned; tracked
 * wallets show how big the audience is in the wider Solana population.
 */
export const AudiencePreviewBody = z.object({
  tiers: z.array(z.object({ name: z.string(), rewardPerUser: z.string(), maxWinners: z.number().int(), rule: SegmentRule.nullish() })).max(10),
});
export const AudiencePreview = z.object({
  population: z.object({ people: z.number().int(), appUsers: z.number().int() }),
  eligible: z.object({ people: z.number().int(), appUsers: z.number().int() }),
  maxBudget: z.string(),
  tiers: z.array(z.object({
    name: z.string(),
    matchedPeople: z.number().int(),
    matchedAppUsers: z.number().int(),
    slots: z.number().int(),
    budget: z.string(),
    sample: z.array(z.object({ personId: z.number().int(), label: z.string(), kind: z.enum(['app', 'tracked']), volumeUsd365d: z.number(), portfolioUsd: z.number() })),
  })),
});
export type AudiencePreview = z.infer<typeof AudiencePreview>;

// ---------- overview, jobs, data ----------

/** GET /admin/analytics/overview */
export const AnalyticsOverview = z.object({
  counts: z.object({
    people: z.number().int(), appUsers: z.number().int(), trackedPeople: z.number().int(), wallets: z.number().int(), trades: z.number().int(),
    transfers: z.number().int(), tokens: z.number().int(), segments: z.number().int(), campaigns: z.number().int(),
  }),
  freshness: z.object({
    lastSync: z.string().nullable(), lastSnapshot: z.string().nullable(), metricsAt: z.string().nullable(),
    pricedTradesPct: z.number().nullable(), tokensCategorised: z.number().int(), tokensSpam: z.number().int(), tokensManual: z.number().int(),
  }),
  syncStatus: z.array(z.object({ status: z.string(), wallets: z.number().int() })),
  syncErrors: z.array(z.object({ address: z.string(), error: z.string(), at: z.string().nullable() })),
  charts: z.object({
    dailyTrades: z.array(z.object({ day: z.string(), trades: z.number().int(), volumeUsd: z.number() })), // last 120 days
    txTypes: z.array(z.object({ key: z.string(), count: z.number().int() })),
    protocols: z.array(z.object({ key: z.string(), count: z.number().int(), volumeUsd: z.number() })),
    categories: z.array(z.object({ key: z.string(), valueUsd: z.number() })), // holdings by category, spam left out
    sizeBands: z.array(z.object({ key: z.string(), people: z.number().int() })),
    coverage: z.array(z.object({ bucket: z.string(), people: z.number().int() })),
  }),
});
export type AnalyticsOverview = z.infer<typeof AnalyticsOverview>;

export const JobRun = z.object({
  id: z.number().int(), key: z.string(), trigger: z.enum(['schedule', 'manual']), status: z.enum(['running', 'ok', 'error']),
  startedAt: z.string(), finishedAt: z.string().nullable(), stats: z.record(z.string(), z.unknown()), log: z.string(),
});
export type JobRun = z.infer<typeof JobRun>;
/** GET /admin/analytics/jobs */
export const JobList = z.object({
  jobs: z.array(z.object({ key: z.string(), title: z.string(), about: z.string(), lastRun: JobRun.nullable() })),
  running: z.string().nullable(),
  nextDailyAt: z.string().nullable(),
});
export type JobList = z.infer<typeof JobList>;

/** GET /admin/analytics/data/:name (tokens | wallets | people | trades | transfers | holdings) */
export const DataPage = z.object({
  name: z.string(),
  columns: z.array(z.string()),
  rows: z.array(z.record(z.string(), z.unknown())),
  total: z.number().int(),
});
export type DataPage = z.infer<typeof DataPage>;

/** PATCH /admin/analytics/tokens/:mint: a hand correction (admin only); it wins over CoinGecko from then on. */
export const TokenPatch = z.object({ category: z.string().max(40).nullish(), isSpam: z.boolean().nullish() });

/**
 * POST /admin/analytics/rule/nl: plain English ("people who bought meme coins for over $500 in the last month and
 * still hold some") turned into a rule by DeepSeek, checked against the catalog before it is returned.
 */
export const RuleNlBody = z.object({ text: z.string().min(3).max(1000) });
export const RuleNlResult = z.object({
  rule: SegmentRule,
  text: z.string(),
  /** what the model could not map (an unknown category, a metric that does not exist), in plain words */
  notes: z.array(z.string()),
});
export type RuleNlResult = z.infer<typeof RuleNlResult>;
