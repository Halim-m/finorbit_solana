import { TOKEN_CATEGORIES } from '../categories.js';

/**
 * Everything a segment rule may filter on, Solana edition (port of analytics-core `segments/catalog.ts`). The compiler
 * only turns catalog entries into SQL, so this list is the whole query surface: a new filterable number is added here.
 * Scalar keys are the columns of `analytics_person_metrics`; family keys ("category.bought_usd") take a param written
 * in brackets in the text form ("category[meme].bought_usd") and are read from the daily facts and the holdings.
 */

export type MetricType = 'usd' | 'count' | 'pct' | 'score' | 'days' | 'date' | 'enum' | 'list' | 'text';
export type Family = 'category' | 'token' | 'txtype' | 'protocol';

export const OPS: Readonly<Record<MetricType, readonly string[]>> = {
  usd: ['=', '!=', '>', '>=', '<', '<='],
  count: ['=', '!=', '>', '>=', '<', '<='],
  days: ['=', '!=', '>', '>=', '<', '<='],
  pct: ['>', '>=', '<', '<='],
  score: ['>', '>=', '<', '<='],
  date: ['before', 'after'],
  enum: ['=', '!=', 'in', 'not_in'],
  list: ['has', 'not_has', 'has_any', 'has_all'],
  text: ['=', '!=', 'contains', 'not_contains'],
};

/** Multi-value operators: the value is a list. */
export const LIST_OPS = new Set(['in', 'not_in', 'has_any', 'has_all']);

export const SIZE_BANDS = ['shrimp', 'fish', 'dolphin', 'whale'] as const;
export const TX_TYPES = ['swap', 'transfer'] as const;
export const KINDS = ['app', 'tracked'] as const;
export const SOURCES = ['app', 'active_trader', 'top_holder', 'top_trader', 'manual'] as const;
export const CATEGORY_KEYS: readonly string[] = TOKEN_CATEGORIES.map((c) => c.key);

export interface Metric {
  /** "volume_usd_365d" or "category.bought_usd" */
  readonly key: string;
  readonly label: string;
  readonly group: string;
  readonly type: MetricType;
  /** the scalar's column in analytics_person_metrics, or the family's column name */
  readonly column: string;
  readonly desc: string;
  /** needs a param (category key, mint, tx type or DEX) */
  readonly family: Family | null;
  /** can be asked within a time window ("in the last 30 days"): read from the daily facts */
  readonly windowed: boolean;
  /** "for the first time within the window": nothing of it before the window */
  readonly firstable: boolean;
  /** can be asked as of a past day (holdings): read from that day's close */
  readonly asOf: boolean;
  /** enum metrics with a fixed vocabulary; top_protocol's values come from the data */
  readonly values?: readonly string[];
}

type Options = Partial<Pick<Metric, 'desc' | 'family' | 'windowed' | 'firstable' | 'asOf' | 'values'>>;
const m = (key: string, label: string, group: string, type: MetricType, o: Options = {}, column = key): Metric => ({
  key,
  label,
  group,
  type,
  column,
  desc: o.desc ?? '',
  family: o.family ?? null,
  windowed: o.windowed ?? false,
  firstable: o.firstable ?? false,
  asOf: o.asOf ?? false,
  ...(o.values ? { values: o.values } : {}),
});

const W = { windowed: true } as const;
const WF = { windowed: true, firstable: true } as const;
const A = { asOf: true } as const;

const SCORES: readonly [key: string, label: string, desc: string][] = [
  ['holder', 'Holder', 'USD-weighted days held of current holdings since the first buy seen (7 days → 0, 180 days → 1).'],
  ['trader', 'Trader', 'Swap volume of the last 365 days against the portfolio, on a log scale (10× the portfolio = 1).'],
  ['recency', 'Recency', '1 when active within 30 days, falling to 0 at 365 days.'],
  ['defi_native', 'DeFi native', 'Share of volume in DeFi and liquid staking tokens.'],
  ['degen', 'Degen', 'Share of volume in meme and long-tail (under $1M liquidity) tokens.'],
  ['airdrop_farmer', 'Airdrop farmer', 'Spam tokens received / all tokens received.'],
  ['low_value_activity', 'Low-value activity', 'Trades under $1 / priced trades (needs 10+ priced trades).'],
  ['bot', 'Bot-like', 'Busiest day: trades per day / 100, capped at 1.'],
];

type FamilyColumn = [column: string, label: string, type: MetricType, desc: string, extra?: Options];

const CATEGORY_COLUMNS: readonly FamilyColumn[] = [
  ['distinct_tokens_bought', 'Distinct tokens bought', 'count', 'Different tokens of the category bought by swap.', WF],
  ['distinct_tokens_held', 'Distinct tokens held', 'count', 'Different tokens of the category held at the latest daily close.', A],
  ['distinct_tokens_traded', 'Distinct tokens traded', 'count', 'Different tokens of the category bought, sold or transferred.', WF],
  ['bought_usd', 'Bought (USD)', 'usd', 'USD of the category bought by swap (value at the trade).', W],
  ['sold_usd', 'Sold (USD)', 'usd', 'USD of the category sold by swap.', W],
  ['net_invested_usd', 'Net invested (USD)', 'usd', 'Bought − sold.', W],
  ['held_usd', 'Held (USD)', 'usd', 'Value held at the latest daily close.', A],
  ['buy_count', 'Buys', 'count', 'Swaps that bought a token of the category.', WF],
  ['sell_count', 'Sells', 'count', 'Swaps that sold a token of the category.', WF],
  ['inflow_usd', 'Inflow (USD)', 'usd', 'Everything of the category that came in, by swap or transfer.', W],
  ['outflow_usd', 'Outflow (USD)', 'usd', 'Everything of the category that went out, by swap or transfer.', W],
  ['transfer_count', 'Transfers', 'count', 'Transfers of tokens of the category, in and out.', WF],
];

const TOKEN_COLUMNS: readonly FamilyColumn[] = [
  ['held_usd', 'Held (USD)', 'usd', 'Value of this token held at the latest daily close.', A],
  ['bought_usd', 'Bought (USD)', 'usd', 'USD of this token bought by swap.', W],
  ['sold_usd', 'Sold (USD)', 'usd', 'USD of this token sold by swap.', W],
  ['buy_count', 'Buys', 'count', 'Swaps that bought this token.', WF],
  ['sell_count', 'Sells', 'count', 'Swaps that sold this token.', WF],
  ['realized_pnl_usd', 'Realized PnL (USD)', 'usd', 'Realized profit or loss on this token (CoinGecko PnL).'],
];

const ACTIVITY_COLUMNS: readonly FamilyColumn[] = [
  ['tx_count', 'Transactions', 'count', '', WF],
  ['volume_usd', 'Volume (USD)', 'usd', '', W],
  ['tx_count_365d', 'Transactions (365d)', 'count', ''],
  ['volume_usd_365d', 'Volume (365d, USD)', 'usd', ''],
];

const family = (name: Family, group: string, columns: readonly FamilyColumn[]): Metric[] =>
  columns.map(([column, label, type, desc, extra]) => m(`${name}.${column}`, label, group, type, { desc, family: name, ...extra }, column));

export const METRICS: readonly Metric[] = [
  // portfolio
  m('portfolio_usd', 'Portfolio value', 'Portfolio', 'usd', { desc: 'Value of every priced, non-spam token at the latest daily close.', ...A }),
  m('buying_power_usd', 'Buying power', 'Portfolio', 'usd', { desc: 'SOL, stablecoins and holdings of tokens with $100k+ liquidity.' }),
  m('dry_powder_usd', 'Dry powder', 'Portfolio', 'usd', { desc: 'SOL plus stablecoins: money ready to spend.' }),
  m('size_band', 'Size', 'Portfolio', 'enum', { desc: 'shrimp < $1k ≤ fish < $100k ≤ dolphin < $1M ≤ whale.', values: SIZE_BANDS }),
  m('holdings_stablecoin_usd', 'In stablecoins', 'Portfolio', 'usd'),
  m('holdings_staking_usd', 'In liquid staking', 'Portfolio', 'usd', { desc: 'Liquid staking tokens (category lst).' }),
  m('holdings_longtail_usd', 'In long-tail tokens', 'Portfolio', 'usd', { desc: 'Tokens with under $1M liquidity.' }),
  m('holdings_idle_usd', 'Idle', 'Portfolio', 'usd', { desc: 'Everything not in stablecoins, staking or long-tail tokens.' }),
  m('distinct_tokens_held', 'Distinct tokens held', 'Portfolio', 'count', { desc: 'Non-spam tokens held at the latest daily close.' }),
  // volume / activity
  m('total_volume_usd', 'Total volume', 'Volume', 'usd', { desc: 'USD of every priced swap and transfer synced. With a window: within it.', ...W }),
  m('volume_usd_365d', 'Volume (365d)', 'Volume', 'usd', { desc: 'USD of priced swaps and transfers in the last 365 days.' }),
  m('tx_count', 'Transactions', 'Activity', 'count', { desc: 'Swaps plus transfers. With a window: within it.', ...WF }),
  m('active_months', 'Active months', 'Activity', 'count', { desc: 'Calendar months with any transaction. With a window: within it.', ...W }),
  m('wallet_age_days', 'Wallet age (days)', 'Activity', 'days', { desc: 'Days since the first trade or transfer seen.' }),
  m('inactive_days', 'Days since last transaction', 'Activity', 'days'),
  m('first_seen', 'First transaction', 'Activity', 'date', { desc: 'Day of the first transaction seen. With a window: the first one within it.', ...W }),
  m('last_seen', 'Last transaction', 'Activity', 'date', { desc: 'Day of the latest transaction. With a window: the last one within it.', ...W }),
  m('max_trades_per_day', 'Most trades in a day', 'Activity', 'count'),
  // trading results
  m('realized_pnl_usd', 'Realized PnL', 'Trading results', 'usd', { desc: 'Realized profit or loss over all tokens (CoinGecko PnL).' }),
  m('unrealized_pnl_usd', 'Unrealized PnL', 'Trading results', 'usd', { desc: 'Profit or loss on what is still held.' }),
  m('net_pnl_usd', 'Net PnL', 'Trading results', 'usd', { desc: 'Realized plus unrealized.' }),
  m('tokens_traded', 'Tokens traded', 'Trading results', 'count', { desc: 'Tokens with a PnL record.' }),
  m('win_rate_pct', 'Win rate', 'Trading results', 'pct', { desc: 'Tokens with positive realized PnL / tokens with any realized PnL (0–1).' }),
  // identity
  m('wallet_count', 'Wallets', 'Identity', 'count'),
  m('top_category', 'Top category', 'Identity', 'enum', { desc: 'The token category with most volume.', values: CATEGORY_KEYS }),
  m('top_protocol', 'Top DEX', 'Identity', 'enum', { desc: 'The DEX with most volume.' }),
  m('kind', 'Kind', 'Identity', 'enum', { desc: 'app = an app account; tracked = a wallet found through CoinGecko.', values: KINDS }),
  m('source', 'Source', 'Identity', 'enum', { desc: 'How the person came in.', values: SOURCES }),
  // data quality
  m('usd_coverage_pct', 'USD coverage', 'Data quality', 'pct', { desc: 'Priced trades / trades (0–1). Low means USD numbers read short.' }),
  // scores
  ...SCORES.map(([key, label, desc]) => m(`score_${key}`, label, 'Scores', 'score', { desc })),
  ...family('category', 'Token category', CATEGORY_COLUMNS),
  ...family('token', 'Token', TOKEN_COLUMNS),
  ...family('txtype', 'Transaction type', ACTIVITY_COLUMNS),
  ...family('protocol', 'DEX', ACTIVITY_COLUMNS),
];

export const BY_KEY: ReadonlyMap<string, Metric> = new Map(METRICS.map((x) => [x.key, x]));

/** What a family's param is called in messages. */
export const PARAM_NAME: Readonly<Record<Family, string>> = { category: 'category', token: 'token mint', txtype: 'transaction type', protocol: 'DEX' };

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const SLUG = /^[a-z0-9][a-z0-9._-]{0,63}$/;

/** Whether a family param is acceptable without looking at the data: fixed lists for category and tx type, a base58
 *  mint for tokens, a slug for DEXes (the DEXes that exist are a data question, checked by the plain-English path). */
export function paramShapeOk(f: Family, param: string): boolean {
  if (f === 'category') return CATEGORY_KEYS.includes(param);
  if (f === 'txtype') return (TX_TYPES as readonly string[]).includes(param);
  if (f === 'token') return BASE58.test(param);
  return SLUG.test(param);
}

/** Fixed values of an enum metric; null when the data decides (top_protocol). */
export const enumValues = (metric: Metric): readonly string[] | null => metric.values ?? null;
