import { Inject, Injectable } from '@nestjs/common';
import type {
  AnalyticsCatalog,
  ExplainResult,
  PeopleGroupBody,
  PeopleGroupResult,
  PeopleQueryBody,
  PeopleQueryResult,
  PersonRow,
  RuleNlResult,
  SegmentRule,
} from '@finscope/contracts';
import type { z } from 'zod';
import { CLOCK, type Clock } from '../../../../shared/kernel/clock.js';
import { DomainError } from '../../../../shared/kernel/domain-error.js';
import { NicknameDirectory } from '../../../identity/index.js';
import { TOKEN_CATEGORIES } from '../../domain/categories.js';
import { BY_KEY, CATEGORY_KEYS, KINDS, METRICS, OPS, paramShapeOk, SIZE_BANDS, SOURCES, TX_TYPES } from '../../domain/segments/catalog.js';
import { explain, flatten } from '../../domain/segments/explain.js';
import { translate, type RuleVocabulary } from '../../domain/segments/nl.js';
import { formatRule, parseField, parseQuery } from '../../domain/segments/query-text.js';
import { conditions, type Group, parseRule, resolve, RuleError, valueKey } from '../../domain/segments/rule.js';
import { CHAT_MODEL, type ChatModel } from '../../ports/chat-model.js';
import { type GroupBy, type MetricRef, PEOPLE_STORE, type PeopleStore, type PersonRecord } from '../../ports/segments/people-store.js';

export const DEFAULT_COLUMNS = ['portfolio_usd', 'volume_usd_365d', 'tx_count', 'size_band', 'top_category', 'wallet_age_days', 'last_seen', 'usd_coverage_pct'];
export const DEFAULT_SORT = 'volume_usd_365d';
/** people/group fields that are families: each param the person has activity in is a group */
const FAMILY_GROUPS = new Set(['category', 'txtype', 'protocol']);

type PeopleGroupInput = z.infer<typeof PeopleGroupBody>;
type Value = PersonRow['values'][string];

/** A rule problem as the API reports it: 422 rule_invalid with the catalog's message. */
export function ruleInvalid(error: RuleError, extra: Record<string, unknown> = {}): DomainError {
  return new DomainError('invalid', 'rule_invalid', { ...extra, message: error.message });
}

/** The rule tree as the contracts type it (values were checked by the catalog). */
export const asContract = (rule: Group): SegmentRule => rule as unknown as SegmentRule;

function toValue(value: unknown): Value {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number' || typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(String);
  return String(value);
}

/**
 * The segment engine as the console uses it: the catalog, the rule language both ways and in plain English, people
 * matching a rule (columns, sort, paging, search, scope), groups, and why one person does or does not match. App
 * accounts are named by their nickname (identity module), never by email.
 */
@Injectable()
export class Segments {
  constructor(
    @Inject(PEOPLE_STORE) private readonly store: PeopleStore,
    @Inject(CHAT_MODEL) private readonly chat: ChatModel,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly nicknames: NicknameDirectory,
  ) {}

  async catalog(): Promise<AnalyticsCatalog> {
    const protocols = await this.store.protocols();
    return {
      metrics: METRICS.map((m) => ({
        key: m.key,
        label: m.label,
        group: m.group,
        type: m.type,
        desc: m.desc,
        family: m.family,
        windowed: m.windowed,
        firstable: m.firstable,
        asOf: m.asOf,
        ...(m.key === 'top_protocol' ? { values: protocols } : m.values ? { values: [...m.values] } : {}),
      })),
      ops: Object.fromEntries(Object.entries(OPS).map(([type, ops]) => [type, [...ops]])),
      categories: TOKEN_CATEGORIES.map((c) => ({ key: c.key, label: c.label })),
      txTypes: [...TX_TYPES],
      protocols,
      sizeBands: [...SIZE_BANDS],
    };
  }

  /** A stored or submitted rule, checked against the catalog. */
  rule(raw: unknown): Group {
    try {
      return parseRule(raw ?? {});
    } catch (error) {
      if (error instanceof RuleError) throw ruleInvalid(error);
      throw error;
    }
  }

  parse(text: string): { rule: SegmentRule; text: string } {
    try {
      const rule = parseQuery(text);
      return { rule: asContract(rule), text: formatRule(rule) };
    } catch (error) {
      if (error instanceof RuleError) throw ruleInvalid(error);
      throw error;
    }
  }

  format(raw: unknown): { text: string } {
    return { text: formatRule(this.rule(raw)) };
  }

  /** Plain English to a rule by the chat model; `ai_unavailable` (503) passes through. */
  async nl(text: string): Promise<RuleNlResult> {
    try {
      const t = await translate(this.chat, text, await this.vocabulary(), { today: this.clock.now().toISOString().slice(0, 10) });
      return { rule: asContract(t.rule), text: t.text, notes: t.notes };
    } catch (error) {
      if (error instanceof RuleError) throw new DomainError('invalid', 'nl_no_rule', { message: error.message });
      throw error;
    }
  }

  async vocabulary(): Promise<RuleVocabulary> {
    const [protocols, tokens] = await Promise.all([this.store.protocols(), this.store.knownTokens(150)]);
    return {
      tokens,
      category: CATEGORY_KEYS,
      txtype: TX_TYPES,
      protocol: protocols,
      size_band: SIZE_BANDS,
      top_category: CATEGORY_KEYS,
      top_protocol: protocols,
      kind: KINDS,
      source: SOURCES,
    };
  }

  /** 'category[meme].bought_usd' (or 'category.bought_usd|meme') -> what is read for that column. */
  column(spec: string): MetricRef {
    const [metric, param] = parseField(spec);
    const m = BY_KEY.get(metric);
    if (!m || (m.family ? !param || !paramShapeOk(m.family, param) : param !== null)) {
      throw new DomainError('invalid', 'column_invalid', { column: spec });
    }
    return { metric, param };
  }

  /** A column read in the segment's period (the rule's own window), as a condition on it would be. */
  private inPeriod(ref: MetricRef, rule: Group): MetricRef {
    if (!rule.window) return ref;
    return { ...ref, ...resolve({ metric: ref.metric }, rule.window) };
  }

  async query(body: PeopleQueryBody): Promise<PeopleQueryResult> {
    const rule = this.rule(body.rule);
    const specs = body.columns.length ? body.columns : DEFAULT_COLUMNS;
    const columns = specs.map((s) => this.inPeriod(this.column(s), rule));
    const sort = this.inPeriod(this.column(body.sort ?? DEFAULT_SORT), rule);
    const page = await this.store.query(
      { rule, scope: body.scope, search: await this.search(body.q) },
      columns,
      sort,
      body.dir !== 'asc',
      body.page,
      body.size,
    );
    const labels = await this.labels(page.rows);
    return {
      total: page.total,
      appUsers: page.appUsers,
      rows: page.rows.map((r) => ({
        ...this.row(r, labels),
        values: Object.fromEntries(specs.map((s, i) => [s, toValue(r.values[i])])),
      })),
    };
  }

  async group(body: PeopleGroupInput): Promise<PeopleGroupResult> {
    const rule = this.rule(body.rule);
    let by: GroupBy;
    if (FAMILY_GROUPS.has(body.by)) by = { family: body.by as 'category' | 'txtype' | 'protocol' };
    else {
      const m = BY_KEY.get(body.by);
      if (!m || m.family || !['enum', 'count', 'days'].includes(m.type)) throw new DomainError('invalid', 'group_invalid', { by: body.by });
      by = { metric: m.key };
    }
    let metric: MetricRef | null = null;
    let familyMetric: string | null = null;
    if (body.metric) {
      const bare = BY_KEY.get(body.metric);
      // "category.bought_usd" grouped by category: each group's own number
      if (bare?.family && 'family' in by && bare.family === by.family) familyMetric = bare.key;
      else {
        metric = this.inPeriod(this.column(body.metric), rule);
        if (!['usd', 'count', 'pct', 'score', 'days'].includes(BY_KEY.get(metric.metric)!.type)) throw new DomainError('invalid', 'metric_not_numeric', { metric: body.metric });
      }
    }
    const groups = await this.store.group({ rule, scope: body.scope }, by, metric, familyMetric);
    return { groups };
  }

  /** Whether one person matches the rule, condition by condition with their actual values. */
  async explain(personId: number, raw: unknown): Promise<ExplainResult> {
    const rule = this.rule(raw);
    if (!(await this.store.person(personId))) throw new DomainError('not_found', 'person_not_found');
    const found = conditions(rule);
    const values = (await this.store.values([personId], found.map(({ condition, window, asOf }) => ({ ...condition, window, asOf })))).get(personId) ?? [];
    const tree = explain(rule, new Map(found.map(({ condition, window, asOf }, i) => [valueKey(condition, { window, asOf }), values[i]])));
    return { matches: await this.store.matches(personId, rule), conditions: flatten(tree) };
  }

  /** How people are named in the console: app accounts by nickname, tracked wallets by their label or address. */
  async labels(records: readonly PersonRecord[]): Promise<Map<number, string>> {
    const userIds = records.flatMap((r) => (r.kind === 'app' && r.userId !== null ? [r.userId] : []));
    return userIds.length ? this.nicknames.nicknamesOf([...new Set(userIds)]) : new Map();
  }

  labelOf(r: PersonRecord, nicknames: ReadonlyMap<number, string>): string {
    if (r.kind === 'app') return (r.userId !== null ? nicknames.get(r.userId) : undefined) ?? `Account ${r.userId ?? r.personId}`;
    const wallet = r.wallets[0];
    return r.label ?? (wallet ? `${wallet.slice(0, 4)}…${wallet.slice(-4)}` : `Wallet ${r.personId}`);
  }

  private row(r: PersonRecord, nicknames: ReadonlyMap<number, string>): Omit<PersonRow, 'values'> {
    return { personId: r.personId, kind: r.kind, userId: r.userId, label: this.labelOf(r, nicknames), source: r.source, wallets: r.wallets };
  }

  /** The search text, plus the app accounts whose nickname contains it (nicknames live in the identity module). */
  private async search(q: string | null | undefined): Promise<{ text: string; userIds: number[] } | undefined> {
    const text = q?.trim();
    if (!text) return undefined;
    const ids = await this.store.appUserIds();
    const names = ids.length ? await this.nicknames.nicknamesOf(ids) : new Map<number, string>();
    const needle = text.toLowerCase();
    return { text, userIds: [...names].filter(([, name]) => name.toLowerCase().includes(needle)).map(([id]) => id) };
  }
}
