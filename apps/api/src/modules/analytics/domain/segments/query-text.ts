import { type Condition, type Group, isGroup, parseRule, RuleError, type RuleNode, type Window } from './rule.js';

/**
 * The text form of a rule, both ways (port of analytics-core `segments/query-text.ts`), with time windows:
 *
 *    volume_usd_365d >= 10k AND category[meme].distinct_tokens_bought >= 5
 *      AND (size_band IN (whale, dolphin) OR top_protocol = raydium)
 *      AND NOT txtype[transfer].tx_count > 100
 *    token[JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN].held_usd >= 100
 *    protocol[orca].volume_usd > 1k WITHIN 30d
 *    WITHIN 30d (category[meme].bought_usd >= 100 AND txtype[swap].tx_count >= 5)
 *    FIRST category[ai].buy_count >= 1 WITHIN 30d
 *    txtype[swap].volume_usd > 1k BETWEEN 2026-03-01 AND 2026-04-30
 *    tx_count >= 3 SINCE 2026-01-01        (that day and after)
 *    tx_count >= 3 UNTIL 2026-06-30        (up to and including that day)
 *    category[ai].held_usd >= 500 ASOF 2026-01-31
 *
 * A window before a parenthesis is a period for everything inside; on the whole rule it is the segment's period:
 *
 *    SINCE 2026-01-01 (category[ai].bought_usd >= 20 AND portfolio_usd >= 1k)
 *
 * `family[param].column` addresses the per-category / token / tx-type / DEX metrics (whatever is between the brackets
 * is the param, so a mint starting with a digit needs no quotes); numbers take k / m suffixes. parseQuery() returns the
 * tree the visual builder edits; formatRule() turns any valid tree back into this text.
 */

export class QueryError extends RuleError {}

/** `raw` keeps a keyword's original spelling. */
type Token = [kind: 'str' | 'date' | 'num' | 'op' | 'param' | 'punct' | 'word' | 'dot' | 'kw', value: string, raw?: string];

const TOKEN =
  /(?<ws>\s+)|(?<str>'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")|(?<param>\[[^\]\s]*\])|(?<date>\d{4}-\d{2}-\d{2})|(?<num>-?\d+(?:\.\d+)?[kKmM]?)|(?<op>!=|>=|<=|=|>|<)|(?<punct>[(),])|(?<word>[A-Za-z_][\w.-]*)|(?<dot>\.)/y;

const KEYWORDS = new Set(['AND', 'OR', 'NOT', 'IN', 'HAS', 'ANY', 'ALL', 'CONTAINS', 'BEFORE', 'AFTER', 'WITHIN', 'BETWEEN', 'SINCE', 'UNTIL', 'FIRST', 'ASOF']);
const DAY_UNITS = new Set(['d', 'days', 'day']);

function tokens(text: string): Token[] {
  const out: Token[] = [];
  let pos = 0;
  while (pos < text.length) {
    TOKEN.lastIndex = pos;
    const m = TOKEN.exec(text);
    if (!m || !m.groups) throw new QueryError(`cannot read: '${text.slice(pos, pos + 12)}'`);
    pos = TOKEN.lastIndex;
    const kind = Object.entries(m.groups).find(([, v]) => v !== undefined)![0] as Token[0] | 'ws';
    if (kind === 'ws') continue;
    const value = m[0];
    if (kind === 'word' && KEYWORDS.has(value.toUpperCase())) out.push(['kw', value.toUpperCase(), value]);
    else if (kind === 'param') out.push(['param', value.slice(1, -1)]);
    else out.push([kind, value]);
  }
  return out;
}

type Raw = Record<string, unknown>;
const isRawGroup = (node: Raw) => 'rules' in node;

class Parser {
  private readonly toks: Token[];
  private i = 0;

  constructor(text: string) {
    this.toks = tokens(text);
  }

  private peek(offset = 0): Token | undefined {
    return this.toks[this.i + offset];
  }

  private take(kind?: Token[0], value?: string): string {
    const tok = this.peek();
    if (!tok || (kind && tok[0] !== kind) || (value && tok[1] !== value)) {
      throw new QueryError(`expected '${value ?? kind ?? 'an expression'}', found '${tok ? tok[1] : 'the end'}'`);
    }
    this.i += 1;
    return tok[1];
  }

  private accept(kind: Token[0], value?: string): boolean {
    const tok = this.peek();
    if (tok && tok[0] === kind && (value === undefined || tok[1] === value)) {
      this.i += 1;
      return true;
    }
    return false;
  }

  parse(): Raw {
    if (!this.toks.length) return { op: 'and', negate: false, rules: [] };
    const node = this.expr();
    if (this.peek()) throw new QueryError(`unexpected '${this.peek()![1]}'`);
    return isRawGroup(node) ? node : { op: 'and', negate: false, rules: [node] };
  }

  private expr(): Raw {
    return this.chain('OR', 'or', () => this.term());
  }

  private term(): Raw {
    return this.chain('AND', 'and', () => this.unary());
  }

  private chain(kw: string, op: string, sub: () => Raw): Raw {
    const items = [sub()];
    while (this.accept('kw', kw)) items.push(sub());
    if (items.length === 1) return items[0]!;
    const flat: Raw[] = [];
    // a AND (b AND c) reads the same as a AND b AND c; a group with its own window or a NOT stays a group
    for (const it of items) {
      if (isRawGroup(it) && it.op === op && !it.negate && !it.window) flat.push(...(it.rules as Raw[]));
      else flat.push(it);
    }
    return { op, negate: false, rules: flat };
  }

  private unary(): Raw {
    if (this.accept('kw', 'NOT')) {
      const inner = this.unary();
      if (isRawGroup(inner) && !inner.negate) return { ...inner, negate: true };
      return { op: 'and', negate: true, rules: [inner] };
    }
    const window = this.windowPrefix();
    if (window) {
      const inner = this.parenthesised();
      if (isRawGroup(inner) && !inner.window) return { ...inner, window };
      return { op: 'and', negate: false, rules: [inner], window };
    }
    if (this.peek()?.[0] === 'punct' && this.peek()?.[1] === '(') return this.parenthesised();
    return this.condition();
  }

  private parenthesised(): Raw {
    this.take('punct', '(');
    // "WITHIN 60d ()": a period chosen before any condition
    if (this.accept('punct', ')')) return { op: 'and', negate: false, rules: [] };
    const node = this.expr();
    this.take('punct', ')');
    return isRawGroup(node) ? node : { op: 'and', negate: false, rules: [node] };
  }

  /** WITHIN 30d | BETWEEN 2026-03-01 AND 2026-04-30 | SINCE 2026-03-01 | UNTIL 2026-04-30 */
  private windowPrefix(): Window | undefined {
    if (this.accept('kw', 'WITHIN')) {
      const raw = this.take('num');
      if (!/^\d+$/.test(raw)) throw new QueryError(`WITHIN takes a whole number of days, not '${raw}'`);
      const days = Number(raw);
      if (this.peek()?.[0] === 'word' && DAY_UNITS.has(this.peek()![1].toLowerCase())) this.i += 1;
      return { lastDays: days };
    }
    if (this.accept('kw', 'BETWEEN')) {
      const from = this.take('date');
      this.take('kw', 'AND');
      return { from, to: this.take('date') };
    }
    if (this.accept('kw', 'SINCE')) return { from: this.take('date') };
    if (this.accept('kw', 'UNTIL')) return { to: this.take('date') };
    return undefined;
  }

  private condition(): Raw {
    const cond: Raw = {};
    if (this.accept('kw', 'FIRST')) cond.first = true;
    let name = this.take('word');
    if (this.peek()?.[0] === 'param') {
      cond.param = this.take('param') || null;
      this.take('dot');
      name = `${name}.${this.take('word')}`;
    }
    cond.metric = name;
    [cond.cmp, cond.value] = this.comparison();
    const window = this.windowPrefix();
    if (window) cond.window = window;
    if (this.accept('kw', 'ASOF')) cond.asOf = this.take('date');
    return cond;
  }

  private comparison(): [string, unknown] {
    const tok = this.peek();
    if (!tok) throw new QueryError('a comparison was expected');
    if (tok[0] === 'op') {
      this.i += 1;
      return [tok[1], this.value()];
    }
    const word = this.take('kw');
    if (word === 'NOT') {
      const next = this.take('kw');
      if (next === 'IN') return ['not_in', this.valueList()];
      if (next === 'HAS') return ['not_has', this.value()];
      if (next === 'CONTAINS') return ['not_contains', this.value()];
      throw new QueryError(`NOT ${next} is not understood`);
    }
    if (word === 'IN') return ['in', this.valueList()];
    if (word === 'HAS') {
      if (this.accept('kw', 'ANY')) return ['has_any', this.valueList()];
      if (this.accept('kw', 'ALL')) return ['has_all', this.valueList()];
      return ['has', this.value()];
    }
    if (word === 'CONTAINS') return ['contains', this.value()];
    if (word === 'BEFORE' || word === 'AFTER') return [word.toLowerCase(), this.value()];
    throw new QueryError(`'${word}' cannot be used here`);
  }

  private valueList(): unknown[] {
    this.take('punct', '(');
    const items = [this.value()];
    while (this.accept('punct', ',')) items.push(this.value());
    this.take('punct', ')');
    return items;
  }

  private value(): unknown {
    const tok = this.peek();
    if (!tok) throw new QueryError('a value was expected');
    const [kind, raw] = tok;
    this.i += 1;
    if (kind === 'str') return raw.slice(1, -1).replace(/\\(.)/g, '$1');
    if (kind === 'num') {
      const suffix = raw.slice(-1).toLowerCase();
      const mult = suffix === 'k' ? 1_000 : suffix === 'm' ? 1_000_000 : 1;
      return Number(mult > 1 ? raw.slice(0, -1) : raw) * mult;
    }
    if (kind === 'word' || kind === 'date') return raw;
    throw new QueryError(`a value was expected, found '${raw}'`);
  }
}

/** Text -> the tree as written, not yet checked against the catalog (the plain-English path repairs names in it). */
export function parseQueryRaw(text: string): Record<string, unknown> {
  return new Parser(text).parse();
}

/** Text -> validated rule tree; throws QueryError / RuleError with an English message. */
export function parseQuery(text: string): Group {
  return parseRule(parseQueryRaw(text));
}

const OPS_OUT: Readonly<Record<string, string>> = {
  in: 'IN',
  not_in: 'NOT IN',
  has: 'HAS',
  not_has: 'NOT HAS',
  has_any: 'HAS ANY',
  has_all: 'HAS ALL',
  contains: 'CONTAINS',
  not_contains: 'NOT CONTAINS',
  before: 'BEFORE',
  after: 'AFTER',
};
const BARE = /^[A-Za-z_][\w.-]*$/;

function formatValue(v: unknown): string {
  if (Array.isArray(v)) return `(${v.map(formatValue).join(', ')})`;
  if (typeof v === 'number') return String(v);
  const s = String(v);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s) || (BARE.test(s) && !KEYWORDS.has(s.toUpperCase()))) return s;
  return `'${s.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`;
}

export function formatWindow(w: Window): string {
  if ('lastDays' in w) return `WITHIN ${w.lastDays}d`;
  if (w.from !== undefined && w.to !== undefined) return `BETWEEN ${w.from} AND ${w.to}`;
  return w.from !== undefined ? `SINCE ${w.from}` : `UNTIL ${w.to}`;
}

/** 'category.bought_usd' + 'meme' -> 'category[meme].bought_usd' */
export function formatField(c: Pick<Condition, 'metric' | 'param'>): string {
  if (!c.metric.includes('.') || !c.param) return c.metric;
  const dot = c.metric.indexOf('.');
  return `${c.metric.slice(0, dot)}[${c.param}].${c.metric.slice(dot + 1)}`;
}

export function formatRule(node: RuleNode, top = true): string {
  if (!isGroup(node)) {
    const text = `${node.first ? 'FIRST ' : ''}${formatField(node)} ${OPS_OUT[node.cmp] ?? node.cmp} ${formatValue(node.value)}`;
    return `${text}${node.window ? ` ${formatWindow(node.window)}` : ''}${node.asOf ? ` ASOF ${node.asOf}` : ''}`;
  }
  const parts = node.rules.map((r) => formatRule(r, false));
  const joined = parts.join(` ${node.op.toUpperCase()} `);
  if (node.window) return `${node.negate ? 'NOT ' : ''}${formatWindow(node.window)} (${joined})`;
  if (node.negate) return parts.length !== 1 || isGroup(node.rules[0]!) ? `NOT (${joined})` : `NOT ${joined}`;
  if (top || parts.length === 1) return joined;
  return `(${joined})`;
}

const FIELD = /^(?<family>\w+)\[(?<param>[^\]\s]+)\]\.(?<col>\w+)$/;

/** 'category[meme].bought_usd' -> ['category.bought_usd', 'meme']; also the value-key form 'category.bought_usd|meme'. */
export function parseField(text: string): [metric: string, param: string | null] {
  const trimmed = text.trim();
  const m = FIELD.exec(trimmed);
  if (m?.groups) return [`${m.groups.family}.${m.groups.col}`, m.groups.param ?? null];
  if (trimmed.includes('|')) {
    const [metric = '', param = ''] = trimmed.split('|');
    return [metric.trim(), param.trim() || null];
  }
  return [trimmed, null];
}
