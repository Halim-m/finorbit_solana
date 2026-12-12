import { useState, type FormEvent, type ReactNode } from 'react';
import { describeError } from '../List';
import { short, solscanAccount, solscanToken, solscanTx } from '../lib/format';

/** A page title with a line of explanation and room for actions on the right. */
export function PageHead({ title, sub, children }: { title: ReactNode; sub?: ReactNode; children?: ReactNode }) {
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        {sub && <p className="muted">{sub}</p>}
      </div>
      {children && <div className="row">{children}</div>}
    </div>
  );
}

/** A stat tile; `hint` is a short explanation shown on hover. */
export function Stat({ label, value, hint, sub }: { label: string; value: ReactNode; hint?: string; sub?: ReactNode }) {
  return (
    <div className="stat" title={hint}>
      <span>{label}{hint && <i className="hint" aria-hidden>?</i>}</span>
      <b className={typeof value === 'string' && value.length > 11 ? 'long' : undefined}>{value}</b>
      {sub && <small>{sub}</small>}
    </div>
  );
}

/** A 0..1 meter. */
export function Meter({ value, label }: { value: number | null | undefined; label?: string }) {
  const v = Math.max(0, Math.min(1, Number(value ?? 0) || 0));
  return (
    <span className="meter" role="meter" aria-valuemin={0} aria-valuemax={1} aria-valuenow={v} aria-label={label}>
      <span style={{ width: `${v * 100}%` }} />
    </span>
  );
}

export function Loading({ what = 'Loading' }: { what?: string }) {
  return <p className="muted loading">{what}…</p>;
}

/** A failed request in words; nothing when there is no error. */
export function ErrorLine({ error, what = 'Could not load' }: { error: unknown; what?: string }) {
  if (!error) return null;
  return <p className="error" role="alert">{what}: {describeError(error)}</p>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}

export function Pager({ page, pages, onPage, busy, total, noun = 'rows' }: { page: number; pages: number; onPage: (p: number) => void; busy?: boolean; total?: number; noun?: string }) {
  return (
    <div className="pager">
      <button className="ghost small" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page">‹</button>
      <span>Page {page} of {Math.max(1, pages)}{total !== undefined ? ` · ${total.toLocaleString('en-US')} ${noun}` : ''}</span>
      <button className="ghost small" disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label="Next page">›</button>
      {busy && <span className="muted small">loading…</span>}
    </div>
  );
}

/** A segmented control. */
export function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label?: string }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map(([k, l]) => (
        <button key={k} type="button" className={value === k ? 'on' : ''} aria-pressed={value === k} onClick={() => onChange(k)}>{l}</button>
      ))}
    </div>
  );
}

/** A sortable column header. */
export function SortTh({ label, field, sort, dir, onSort, numeric, title }: {
  label: ReactNode; field: string; sort: string | null | undefined; dir: 'asc' | 'desc'; onSort: (field: string, dir: 'asc' | 'desc') => void; numeric?: boolean; title?: string;
}) {
  const on = sort === field;
  return (
    <th className={`sortable${numeric ? ' num' : ''}`} title={title} aria-sort={on ? (dir === 'asc' ? 'ascending' : 'descending') : 'none'}
      onClick={() => onSort(field, on && dir === 'desc' ? 'asc' : 'desc')}>
      {label}{on ? (dir === 'desc' ? ' ▼' : ' ▲') : ''}
    </th>
  );
}

export function KindBadge({ kind }: { kind: 'app' | 'tracked' | string }) {
  return kind === 'app' ? <span className="tag app" title="An app account with its proven wallets">app</span> : <span className="tag" title="A Solana wallet tracked through CoinGecko">tracked</span>;
}

/** An address (or mint, or signature) shortened, linked to Solscan, full value on hover. */
export function Addr({ value, kind = 'account', full }: { value: string | null | undefined; kind?: 'account' | 'token' | 'tx'; full?: boolean }) {
  if (!value) return <span className="muted">—</span>;
  const href = kind === 'tx' ? solscanTx(value) : kind === 'token' ? solscanToken(value) : solscanAccount(value);
  return <a className="mono" href={href} target="_blank" rel="noreferrer" title={value}>{full ? value : short(value)}</a>;
}

/** A small form that asks for one value (instead of the browser's prompt()). `check` says why a value cannot be used. */
export function InlinePrompt({ label, placeholder, initial = '', submit, check, onSubmit, onCancel, mono }: {
  label: string; placeholder?: string; initial?: string; submit: string; check: (v: string) => string | null;
  onSubmit: (v: string) => Promise<void>; onCancel: () => void; mono?: boolean;
}) {
  const [v, setV] = useState(initial);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const problem = check(v.trim());
  const go = async (e: FormEvent) => {
    e.preventDefault();
    if (problem) return;
    setBusy(true);
    setErr('');
    try {
      await onSubmit(v.trim());
    } catch (x) {
      setErr(describeError(x));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="inline-prompt" onSubmit={go} onKeyDown={(e) => e.key === 'Escape' && onCancel()}>
      <label>{label}
        <input autoFocus className={mono ? 'mono' : undefined} value={v} placeholder={placeholder} onChange={(e) => setV(e.target.value)} />
      </label>
      <div className="row">
        <button type="submit" disabled={busy || !!problem}>{busy ? 'Saving…' : submit}</button>
        <button type="button" className="ghost" onClick={onCancel}>Cancel</button>
        {problem && v !== '' && <span className="muted small">{problem}</span>}
      </div>
      {err && <p className="error">{err}</p>}
    </form>
  );
}

/** A flash message after an action. */
export function Note({ note, onClose }: { note: { ok: boolean; text: ReactNode } | null; onClose?: () => void }) {
  if (!note) return null;
  return (
    <div className={`note ${note.ok ? 'good' : 'bad'}`} role="status">
      <span>{note.text}</span>
      {onClose && <button className="icon" aria-label="Dismiss" onClick={onClose}>×</button>}
    </div>
  );
}

/** The bar a judge sees on every write that is turned off. */
export function JuryHint({ children = 'Read-only for the jury account.' }: { children?: ReactNode }) {
  return <span className="muted small jury-hint">{children}</span>;
}
