// Formatting shared by the analytics pages: numbers, money, dates, addresses, column keys and CSV. Pure: no React.

const nf = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });

const blank = (v: unknown) => v === null || v === undefined || v === '' || (typeof v === 'number' && !Number.isFinite(v));
const toNumber = (v: unknown) => (typeof v === 'number' ? v : Number(v));

/** $1.23M, $12.5K, $950, $0.0012; "—" when there is no value. */
export function usd(v: unknown): string {
  if (blank(v)) return '—';
  const n = toNumber(v);
  if (!Number.isFinite(n)) return '—';
  const a = Math.abs(n);
  const sign = n < 0 ? '−' : '';
  if (a >= 1e9) return `${sign}$${(a / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `${sign}$${(a / 1e6).toFixed(2)}M`;
  if (a >= 1e4) return `${sign}$${(a / 1e3).toFixed(1)}K`;
  if (a >= 1) return `${sign}$${a.toLocaleString('en-US', { maximumFractionDigits: a >= 100 ? 0 : 2 })}`;
  return a === 0 ? '$0' : `${sign}$${a.toPrecision(2)}`;
}

/** 1,234.5 */
export const num = (v: unknown): string => (blank(v) || !Number.isFinite(toNumber(v)) ? '—' : nf.format(toNumber(v)));

/** A fraction 0..1 as a percentage: 0.153 → "15.3%". */
export function pct(v: unknown): string {
  if (blank(v)) return '—';
  const n = toNumber(v) * 100;
  return Number.isFinite(n) ? `${n.toLocaleString('en-US', { maximumFractionDigits: n < 10 ? 1 : 0 })}%` : '—';
}

/** A 0..1 score with two decimals. */
export const score = (v: unknown): string => (blank(v) || !Number.isFinite(toNumber(v)) ? '—' : toNumber(v).toFixed(2));

/** 12 Dec 2026 */
export function day(v: unknown): string {
  if (blank(v)) return '—';
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/** 12 Dec 2026, 14:05 (the viewer's time) */
export function dateTime(v: unknown): string {
  if (blank(v)) return '—';
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/** "5 min ago", "3 h ago", "12 days ago" */
export function ago(v: unknown, now = Date.now()): string {
  if (blank(v)) return '—';
  const t = new Date(String(v)).getTime();
  if (Number.isNaN(t)) return String(v);
  const m = Math.round((now - t) / 60_000);
  if (m < 0) return `in ${inWords(-m)}`;
  return m < 1 ? 'just now' : `${inWords(m)} ago`;
}
const inWords = (m: number) => (m < 60 ? `${m} min` : m < 48 * 60 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} days`);

/** A run's length: "42 s", "3 min 5 s", "1 h 12 min". */
export function duration(from: string, to: string | null, now = Date.now()): string {
  const s = Math.max(0, Math.round(((to ? new Date(to).getTime() : now) - new Date(from).getTime()) / 1000));
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min ${s % 60} s`;
  return `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`;
}

/** 7xKX…AsU2 (Solana addresses are case-sensitive: never lowercased) */
export const short = (a: string | null | undefined): string => (!a ? '—' : a.length > 12 ? `${a.slice(0, 4)}…${a.slice(-4)}` : a);

export const solscanAccount = (a: string) => `https://solscan.io/account/${a}`;
export const solscanToken = (mint: string) => `https://solscan.io/token/${mint}`;
export const solscanTx = (sig: string) => `https://solscan.io/tx/${sig}`;
export const isBase58 = (v: string, min = 32, max = 44) => new RegExp(`^[1-9A-HJ-NP-Za-km-z]{${min},${max}}$`).test(v);

// ---------- column keys: "portfolio_usd", or a family metric with its param "category[meme].bought_usd" ----------

const FIELD = /^(\w+)\[([^\]]+)\]\.(\w+)$/;

/** "category[meme].bought_usd" → { metric: "category.bought_usd", param: "meme" }; a plain key comes back as it is. */
export function parseField(field: string): { metric: string; param: string | null } {
  const m = FIELD.exec(field);
  if (!m) return { metric: field, param: null };
  return { metric: `${m[1]}.${m[3]}`, param: m[2] ?? null };
}

/** ("category.bought_usd", "meme") → "category[meme].bought_usd"; a metric without a family ignores the param. */
export function makeField(metric: string, param?: string | null): string {
  const dot = metric.indexOf('.');
  if (!param || dot < 0) return metric;
  return `${metric.slice(0, dot)}[${param}]${metric.slice(dot)}`;
}

/**
 * A leaderboard's metric as the contract stores it ("metric|param", the segment catalog's value key); the column form
 * "category[meme].bought_usd" is read too.
 */
export function parseBoardMetric(value: string | null | undefined): { metric: string; param: string | null } {
  if (!value) return { metric: '', param: null };
  if (value.includes('|')) {
    const [metric = '', param = ''] = value.split('|');
    return { metric, param: param || null };
  }
  return parseField(value);
}
export const makeBoardMetric = (metric: string, param?: string | null) => (param ? `${metric}|${param}` : metric);

// ---------- labels for codes the data carries ----------

export const FAMILY_LABEL: Record<string, string> = { category: 'Category', token: 'Token', txtype: 'Tx type', protocol: 'DEX' };

const BAND_LABEL: Record<string, string> = {
  shrimp: 'Shrimp (< $1K)', fish: 'Fish ($1K – $100K)', dolphin: 'Dolphin ($100K – $1M)', whale: 'Whale (≥ $1M)',
};
export const bandLabel = (v: string) => BAND_LABEL[v] ?? v;

const SYNC_LABEL: Record<string, string> = { pending: 'pending', ok: 'synced', error: 'error', skipped_bot: 'skipped (bot)', syncing: 'syncing' };
export const syncLabel = (v: string) => SYNC_LABEL[v] ?? v;

const SOURCE_LABEL: Record<string, string> = {
  app: 'App account', active_trader: 'Active trader', active_traders: 'Active trader', top_holder: 'Top holder', top_holders: 'Top holder',
  top_trader: 'Top trader', top_traders: 'Top trader', manual: 'Added by hand',
};
export const sourceLabel = (v: string) => SOURCE_LABEL[v] ?? v;

export const isNumericType = (t?: string) => t === 'usd' || t === 'count' || t === 'pct' || t === 'score' || t === 'days';

/** A metric's value in words, by its catalog type. `label` names enum values (a category key → its label). */
export function byType(type: string | undefined, v: unknown, label: (s: string) => string = bandLabel): string {
  if (Array.isArray(v)) return v.length ? v.map((x) => label(String(x))).join(', ') : '—';
  switch (type) {
    case 'usd': return usd(v);
    case 'pct': return pct(v);
    case 'score': return score(v);
    case 'date': return day(v);
    case 'count': return num(v);
    case 'days': return blank(v) ? '—' : `${num(v)} d`;
    case 'enum': return blank(v) ? '—' : label(String(v));
    default: return blank(v) ? '—' : typeof v === 'boolean' ? (v ? 'yes' : 'no') : String(v);
  }
}

// ---------- CSV ----------

/** One CSV cell: quoted when it holds a comma, quote or line break; a leading = + - @ is defused for spreadsheets. */
export function csvCell(v: unknown): string {
  if (v === null || v === undefined) return '';
  let s = Array.isArray(v) ? v.join(' ') : typeof v === 'object' ? JSON.stringify(v) : String(v);
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?(e[+-]?\d+)?$/i.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Rows to CSV text (CRLF line ends, header first). */
export function toCsv(header: string[], rows: unknown[][]): string {
  return [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

/** Hands a text to the browser as a download. */
export function download(name: string, text: string, type = 'text/csv;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
