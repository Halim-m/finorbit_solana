import type { MonthActivity } from '../../domain/segments/timeline.js';
import type { Group, Window } from '../../domain/segments/rule.js';

/** One number a rule, a column, a leaderboard or a suggestion reads for a person. */
export interface MetricRef {
  readonly metric: string;
  readonly param: string | null;
  readonly window?: Window | undefined;
  readonly first?: boolean | undefined;
  readonly asOf?: string | undefined;
}

export type Scope = 'all' | 'app' | 'tracked';

/** Who a query looks at: the rule, the kind of people, and an optional search (label or wallet fragment, or the app
 *  accounts whose nickname matched, found through the identity module). */
export interface PeopleFilter {
  readonly rule: Group;
  readonly scope: Scope;
  readonly search?: { readonly text: string; readonly userIds: readonly number[] } | undefined;
}

export interface PersonRecord {
  readonly personId: number;
  readonly kind: 'app' | 'tracked';
  readonly userId: number | null;
  /** the stored label (tracked: e.g. "JUP top holder"); app accounts are named by their nickname by the caller */
  readonly label: string | null;
  readonly source: string;
  readonly wallets: string[];
}

export interface PeoplePage {
  readonly total: number;
  readonly appUsers: number;
  /** each with one value per requested column, in order */
  readonly rows: (PersonRecord & { values: unknown[] })[];
}

/** A people/group field: a scalar metric whose values are the groups, or a family whose params are. */
export type GroupBy = { readonly metric: string } | { readonly family: 'category' | 'txtype' | 'protocol' };

export interface GroupRow {
  readonly key: string;
  readonly people: number;
  readonly sum: number | null;
  readonly median: number | null;
}

/** Tier counts of a first-match assignment: index of the tier, everyone and app accounts in it. */
export interface TierCount {
  readonly tier: number;
  readonly people: number;
  readonly appUsers: number;
}

export interface TierSample {
  readonly tier: number;
  readonly person: PersonRecord;
  readonly volumeUsd365d: number;
  readonly portfolioUsd: number;
}

/** What the profile summary is built from, per app person. */
export interface ProfileInput {
  readonly metrics: Record<string, unknown> | null;
  readonly heldByCategory: Record<string, number>;
  readonly months: MonthActivity[];
}

/**
 * The segment engine's reads over the analytics tables (people, metrics, daily facts, holdings). Rules arrive parsed;
 * the adapter compiles them to parameterised SQL.
 */
export interface PeopleStore {
  query(filter: PeopleFilter, columns: readonly MetricRef[], sort: MetricRef, descending: boolean, page: number, size: number): Promise<PeoplePage>;
  group(filter: PeopleFilter, by: GroupBy, metric: MetricRef | null, familyMetric: string | null): Promise<GroupRow[]>;
  count(rule: Group): Promise<{ people: number; appUsers: number }>;
  person(personId: number): Promise<PersonRecord | null>;
  /** the numbers for each person, in order (explain, suggestions, leaderboards) */
  values(personIds: readonly number[], refs: readonly MetricRef[]): Promise<Map<number, unknown[]>>;
  matches(personId: number, rule: Group): Promise<boolean>;
  /** userIds of app people (the nickname search runs over them) */
  appUserIds(): Promise<number[]>;
  /** app people: person id and account */
  appPeople(): Promise<{ personId: number; userId: number }[]>;
  /** DEXes seen in the activity facts, most volume first */
  protocols(): Promise<string[]>;
  /** The biggest known (not spam) tokens with a symbol, one per symbol, for plain-English rules. */
  knownTokens(limit: number): Promise<{ symbol: string; name: string; mint: string }[]>;
  /** first-match tiers (a null rule matches no one); the population counts everyone and app accounts */
  tierCounts(rules: readonly (Group | null)[]): Promise<{ population: { people: number; appUsers: number }; tiers: TierCount[] }>;
  /** up to `perTier` people per tier, biggest 365-day volume first */
  tierSamples(rules: readonly (Group | null)[], perTier: number): Promise<TierSample[]>;
  /** app accounts in the first tier they match */
  assign(rules: readonly Group[]): Promise<{ userId: number; tier: number }[]>;
  profileInputs(personIds: readonly number[], fromMonth: string): Promise<Map<number, ProfileInput>>;
  /** when app people's metrics were last computed (the oldest, how many have none), and whether a job is running now */
  metricsFreshness(): Promise<{ appPeople: number; missing: number; oldest: Date | null; jobRunning: boolean }>;
}

export const PEOPLE_STORE = Symbol('PeopleStore');
