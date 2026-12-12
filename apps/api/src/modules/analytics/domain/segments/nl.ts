import { BY_KEY, METRICS, type Family, type Metric } from './catalog.js';
import { closeMatches } from './close-matches.js';
import { formatRule, parseQueryRaw } from './query-text.js';
import { conditions, type Group, parseRule, RuleError, unknownValue } from './rule.js';

/**
 * Plain English -> segment rule (port of analytics-core `segments/nl.ts`).
 *
 * The model never writes the rule tree or SQL: it writes the text form, and that text goes through the same parser as a
 * typed query. Near-miss names (a metric, category, DEX or enum value one or two letters off) are repaired against the
 * vocabulary and said so in the notes; anything still unknown goes back to the model once with the error. A made-up
 * metric never reaches the compiler. The result is an ordinary rule the console drops into the visual builder.
 */

export const MAX_REQUEST_CHARS = 1000;

/** A chat model answering with one JSON object (the analytics' CHAT_MODEL port has this shape). */
export interface ChatJson {
  json(system: string, user: string, options?: { timeoutMs?: number; retries?: number; temperature?: number }): Promise<unknown>;
}

/** The vocabulary a rule may use: the fixed lists plus what the data holds (DEXes). */
export interface RuleVocabulary {
  readonly category: readonly string[];
  readonly txtype: readonly string[];
  readonly protocol: readonly string[];
  readonly size_band: readonly string[];
  readonly top_category: readonly string[];
  readonly top_protocol: readonly string[];
  readonly kind: readonly string[];
  readonly source: readonly string[];
  /** Tokens people can be asked about by name: the biggest by market cap first. */
  readonly tokens?: readonly { readonly symbol: string; readonly name: string; readonly mint: string }[];
}

export interface Translation {
  readonly rule: Group;
  readonly text: string;
  /** repairs, assumptions and what was left out, in plain words */
  readonly notes: string[];
}

const TYPE_HINT: Readonly<Record<string, string>> = {
  usd: 'USD amount; plain number, k/m suffix allowed (10k = 10000), may be negative for PnL',
  count: 'whole number',
  pct: 'fraction 0-1 (0.8 = 80%)',
  score: 'score 0-1',
  days: 'whole days',
  date: 'YYYY-MM-DD, only BEFORE / AFTER',
  enum: '= / != / IN (a, b) / NOT IN (a, b)',
  list: 'HAS x / NOT HAS x / HAS ANY (a, b) / HAS ALL (a, b)',
  text: "quoted string: = 'x' / CONTAINS 'x'",
};

const RULES = `You turn a console user's request (in English) into ONE filter query over Solana wallet owners
("people": app accounts and wallets tracked through CoinGecko), written in this exact query language:

  field OP value, joined with AND / OR / NOT and parentheses
  OP for numbers: = != > >= < <=     numbers may use k / m: 10k, 1.5m
  per-family fields: family[param].column
    e.g. category[meme].bought_usd > 100, txtype[swap].tx_count >= 3,
         protocol[raydium].volume_usd_365d >= 1k,
         token[JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN].held_usd >= 50
  enums: size_band IN (whale, dolphin), top_category = meme, kind = app
  dates: last_seen AFTER 2026-01-01

Time (only on fields marked so in the list below):
  - a period counted back from today (today included): append WITHIN Nd to the condition
      category[meme].bought_usd >= 100 WITHIN 30d
  - several conditions in the same period: WITHIN Nd ( ... AND ... )
      WITHIN 30d (category[meme].bought_usd >= 100 AND txtype[swap].tx_count >= 5)
  - a date range, both ends included: BETWEEN YYYY-MM-DD AND YYYY-MM-DD
      txtype[swap].volume_usd > 1k BETWEEN 2026-03-01 AND 2026-04-30
  - from a day on: SINCE YYYY-MM-DD; up to a day: UNTIL YYYY-MM-DD
  - one period for the whole request: put the period before parentheses around everything.
    Inside it [window] fields are counted in the period, [asof] fields are read on its last day,
    unmarked fields stay as they are:
      SINCE 2026-01-01 (category[ai].bought_usd >= 20 AND portfolio_usd >= 1k)
  - for the first time within the period (nothing of it before): FIRST before the condition, plus its period
      FIRST category[ai].buy_count >= 1 WITHIN 30d
  - holdings on a past day: ASOF YYYY-MM-DD
      category[ai].held_usd >= 500 ASOF 2026-01-31
  A period written on a single condition only on fields marked [window]; FIRST only on [first];
  ASOF only on [asof]; never a period and ASOF on the same condition.

Use ONLY the fields and values listed below; never invent a field, category, transaction type or DEX.
A token is named by its Solana mint address only; if the request names a token by symbol and you do not
know its mint for sure, leave that part out and say so in "unsupported".
Wording:
  "at least N" -> >= N, "more than / over N" -> > N, "at most N" -> <= N, "less than / under N" -> < N,
  "and" -> AND, "or" -> OR, "not / without / except" -> NOT.
Meaning:
  - "bought / invested / spent $N in X tokens" = gross swap purchases: category[X].bought_usd;
    "N different X tokens bought" = category[X].distinct_tokens_bought.
    Use net_invested_usd only when the request says "net".
  - "holds / still holds" = held_usd or distinct_tokens_held (latest daily close);
    "held on <date>" = the same with ASOF that day.
  - "N swaps / trades" = txtype[swap].tx_count; "N transactions" = tx_count (swaps + transfers).
  - "volume" with no period = total_volume_usd; "last year / yearly / last 365 days" = volume_usd_365d.
    Same split for txtype/protocol volume_usd vs volume_usd_365d.
    Any other period ("last 30 days", "in March") = the [window] field with WITHIN / BETWEEN.
  - "in the last N days / weeks (N*7 days)" -> WITHIN Nd on [window] fields; "last N months" -> WITHIN (N*30)d;
    a named month or range -> BETWEEN its first and last day; "since X" -> SINCE; "until / before X" -> UNTIL.
  - when one period clearly covers the whole request, wrap the whole query in it once.
  - "for the first time / new to" within a period -> FIRST ... WITHIN / BETWEEN.
  - "active" with no period = inactive_days <= 30; "active in the last N days" = inactive_days <= N.
  - "app users / our users" = kind = app; "tracked wallets" = kind = tracked.
  - whale, dolphin, fish, shrimp are size_band values; "big wallets" = size_band IN (whale, dolphin).
  - "profitable / in profit" = realized_pnl_usd > 0 (or net_pnl_usd when unrealized is meant).
  - "degen", "trader", "holder", "DeFi user", "bot" = the score_* fields, >= 0.6 when no threshold is given.
Whenever you pick a default the request left open (a period, gross vs net, a threshold for a vague word
like "a lot"), say so in "assumptions". Anything no listed field can express goes to "unsupported" instead
of being approximated by an unrelated field.

Answer with a JSON object only:
{"query": "<the query, or empty string if nothing is expressible>",
 "assumptions": ["<plain English>", ...],
 "unsupported": ["<plain English: which part of the request was left out and why>", ...]}

Examples
request: bought at least 5 different meme coins for over $100 in total, with more than $10k volume last year
query: volume_usd_365d > 10k AND category[meme].distinct_tokens_bought >= 5 AND category[meme].bought_usd > 100
request: portfolio of at least $100, at least 500 swaps and net $20 or more into AI tokens
query: portfolio_usd >= 100 AND txtype[swap].tx_count >= 500 AND category[ai].net_invested_usd >= 20
request: whales that trade on raydium or orca but never moved tokens by transfer
query: size_band = whale AND (protocol[raydium].tx_count > 0 OR protocol[orca].tx_count > 0) AND txtype[transfer].tx_count = 0
request: spent more than $100 on AI tokens and did at least 5 swaps in the last 30 days
query: WITHIN 30d (category[ai].bought_usd > 100 AND txtype[swap].tx_count >= 5)
request: bought a meme coin for the first time in the last 2 weeks
query: FIRST category[meme].buy_count >= 1 WITHIN 14d
request: more than $1000 of swap volume in March-April 2026
query: txtype[swap].volume_usd > 1k BETWEEN 2026-03-01 AND 2026-04-30
request: held at least $500 of liquid staking tokens on 31 January 2026
query: category[lst].held_usd >= 500 ASOF 2026-01-31
`;

const fieldName = (m: Metric) => (m.family ? `${m.family}[<${m.family}>].${m.column}` : m.key);

function timeMarks(m: Metric): string {
  const marks = [m.windowed && 'window', m.firstable && 'first', m.asOf && 'asof'].filter(Boolean);
  return marks.length ? ` [${marks.join(', ')}]` : '';
}

/** `today` is the UTC calendar day, YYYY-MM-DD. */
export function systemPrompt(vocabulary: RuleVocabulary, today: string): string {
  const lines = [RULES, `Today is ${today}.`, '', 'Fields:'];
  for (const m of METRICS) {
    const desc = m.desc ? ` — ${m.desc}` : '';
    lines.push(`- ${fieldName(m)} (${m.type}: ${TYPE_HINT[m.type] ?? 'number'}): ${m.label}${desc}${timeMarks(m)}`);
  }
  lines.push(
    '',
    'Allowed values:',
    `- <category>: ${vocabulary.category.join(', ')}`,
    `- <txtype>: ${vocabulary.txtype.join(', ')}`,
    `- <protocol> (DEX slugs seen in the data, most used first): ${vocabulary.protocol.join(', ') || '(none yet)'}`,
    '- <token>: a Solana mint address (base58). When the request names a token by symbol or name, use its mint from this list (symbol, name: mint); a token not in it cannot be used:',
    ...(vocabulary.tokens ?? []).map((t) => `  ${t.symbol}, ${t.name}: ${t.mint}`),
    `- size_band: ${vocabulary.size_band.join(', ')}`,
    `- top_category: ${vocabulary.top_category.join(', ')}`,
    `- top_protocol: ${vocabulary.top_protocol.join(', ') || '(none yet)'}`,
    `- kind: ${vocabulary.kind.join(', ')}`,
    `- source: ${vocabulary.source.join(', ')}`,
  );
  return lines.join('\n');
}

const ENUMS = ['size_band', 'top_category', 'top_protocol', 'kind', 'source'] as const;
type EnumKey = (typeof ENUMS)[number];
const isEnumKey = (key: string): key is EnumKey => (ENUMS as readonly string[]).includes(key);
const FAMILY_WORD: Readonly<Record<Family, string>> = { category: 'category', token: 'token', txtype: 'transaction type', protocol: 'DEX' };

type Raw = Record<string, unknown>;

/** Repairs near-miss names in place (case, a letter or two off) and says what it changed. */
export function repairNames(node: Raw, vocabulary: RuleVocabulary, notes: string[]): void {
  if (Array.isArray(node.rules)) {
    for (const child of node.rules as Raw[]) if (child && typeof child === 'object') repairNames(child, vocabulary, notes);
    return;
  }
  const fix = (kind: string, value: string, allowed: readonly string[], cutoff: number): string => {
    if (allowed.includes(value)) return value;
    const lowered = value.toLowerCase();
    const exact = allowed.find((a) => a.toLowerCase() === lowered || a.toLowerCase() === lowered.replaceAll('_', '-'));
    const [close] = exact ? [exact] : closeMatches(lowered, allowed, 1, cutoff);
    if (!close) return value;
    notes.push(`Read ${kind} '${value}' as '${close}'.`);
    return close;
  };
  let metric = String(node.metric ?? '');
  if (!BY_KEY.has(metric)) {
    metric = fix('field', metric, METRICS.map((m) => m.key), 0.8);
    node.metric = metric;
  }
  const m = BY_KEY.get(metric);
  if (!m) return;
  if (m.family && m.family !== 'token' && typeof node.param === 'string') node.param = fix(FAMILY_WORD[m.family], node.param, vocabulary[m.family], 0.6);
  if (m.type === 'enum' && isEnumKey(m.key)) {
    const allowed = vocabulary[m.key];
    if (Array.isArray(node.value)) node.value = node.value.map((v) => fix(m.key, String(v), allowed, 0.6));
    else if (node.value !== undefined && node.value !== null) node.value = fix(m.key, String(node.value), allowed, 0.6);
  }
}

/** parseRule checks the shape; this checks the vocabulary that depends on the data (DEXes). */
export function checkValues(group: Group, vocabulary: RuleVocabulary): void {
  const problems: string[] = [];
  for (const { condition: c } of conditions(group)) {
    const m = BY_KEY.get(c.metric)!;
    if (m.family === 'protocol' && !vocabulary.protocol.includes(c.param!)) problems.push(unknownValue('DEX', c.param, vocabulary.protocol));
    if (m.key === 'top_protocol') {
      for (const v of Array.isArray(c.value) ? c.value : [c.value]) {
        if (!vocabulary.top_protocol.includes(String(v))) problems.push(unknownValue('DEX', v, vocabulary.top_protocol));
      }
    }
  }
  if (problems.length) throw new RuleError(problems.join('; '));
}

const truthy = (v: unknown) => !(v === null || v === undefined || v === false || v === 0 || v === '' || (Array.isArray(v) && !v.length));

function strings(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((v) => String(v).trim())
    .filter(Boolean)
    .slice(0, 10);
}

/** One request -> one rule, with one repair round when the model's query does not parse or names unknown values. */
export async function translate(llm: ChatJson, request: string, vocabulary: RuleVocabulary, { today }: { today: string }): Promise<Translation> {
  const asked = Array.from(request.trim()).slice(0, MAX_REQUEST_CHARS).join('');
  if (!asked) throw new RuleError("Write a request, e.g. 'people who bought meme coins for over $500 in the last month'.");
  const system = systemPrompt(vocabulary, today);
  let user = `request: ${asked}`;
  let lastError = '';
  for (let round = 0; round < 2; round++) {
    const answer = await llm.json(system, user, { timeoutMs: 45_000, retries: 1, temperature: 0 });
    const out = answer && typeof answer === 'object' && !Array.isArray(answer) ? (answer as Record<string, unknown>) : {};
    const query = truthy(out.query) ? String(out.query).trim() : '';
    const unsupported = strings(out.unsupported);
    if (!query) {
      const reason = unsupported.join('; ') || 'nothing in the request maps to the available fields';
      throw new RuleError(`This request could not be turned into a rule: ${reason}`);
    }
    const repairs: string[] = [];
    let rule: Group;
    try {
      const raw = parseQueryRaw(query);
      repairNames(raw, vocabulary, repairs);
      rule = parseRule(raw);
      checkValues(rule, vocabulary);
    } catch (error) {
      if (!(error instanceof RuleError)) throw error;
      lastError = error.message;
      // one repair round: the same request, the failed query and why it failed
      user = `request: ${asked}\n\nYour previous query was rejected.\nquery: ${query}\nerror: ${lastError}\nFix it using only the listed fields and values.`;
      continue;
    }
    const notes = [...repairs, ...strings(out.assumptions).map((a) => `Assumed: ${a}`), ...unsupported.map((u) => `Left out: ${u}`)];
    return { rule, text: formatRule(rule), notes };
  }
  throw new RuleError(`The model did not produce a valid rule (${lastError}). Try a more specific request, or build it visually or as text.`);
}
