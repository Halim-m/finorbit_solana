import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { browseData, patchToken } from '../api';
import { Addr, Empty, ErrorLine, Note, PageHead, Pager, Seg } from '../components/ui';
import { describeError } from '../List';
import { bandLabel, dateTime, isBase58, num, sourceLabel, syncLabel, usd } from '../lib/format';
import { useCatalog, useDebounced, useNav } from '../lib/hooks';

const TABS: [string, string][] = [['tokens', 'Tokens'], ['wallets', 'Wallets'], ['people', 'People'], ['trades', 'Trades'], ['transfers', 'Transfers'], ['holdings', 'Holdings']];
/** rows per page the data browser returns (the contract has no size field) */
const PAGE = 50;

const words = (col: string) => col.replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/\busd\b/i, '($)').replace(/^./, (c) => c.toUpperCase());
const isUsd = (col: string) => /usd$/i.test(col);
const isTime = (col: string) => /(At|_at|day|date|seen)$/i.test(col) || /^(at|day)$/i.test(col);
const isNum = (col: string, v: unknown) => typeof v === 'number' || (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v) && !/(mint|address|wallet|hash|id)$/i.test(col));
const SPAM_COLS = ['isSpam', 'is_spam', 'spam'];
const CATEGORY_COLS = ['category', 'categoryPrimary', 'category_primary'];

/** The raw tables behind the analytics, paged and searchable. Admins correct a token's category or spam flag here. */
export function Data({ tab = 'tokens' }: { tab?: string }) {
  const { admin, go } = useNav();
  const { catalog, categoryLabel } = useCatalog();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const q = useDebounced(search.trim(), 300);
  const res = useQuery({ queryKey: ['data', tab, page, q], queryFn: () => browseData(tab, page, q), placeholderData: keepPreviousData });
  // while another table loads, the previous one's rows are not shown under the new tab
  const d = res.isPlaceholderData && res.data?.name !== tab ? undefined : res.data;
  const columns = d?.columns ?? [];
  const pages = d ? Math.max(1, Math.ceil(d.total / PAGE)) : 1;
  const spamCol = columns.find((c) => SPAM_COLS.includes(c));
  const catCol = columns.find((c) => CATEGORY_COLS.includes(c));
  const editable = admin && tab === 'tokens' && columns.includes('mint');

  const patch = async (mint: string, body: { category?: string | null; isSpam?: boolean }) => {
    setNote(null);
    try {
      await patchToken(mint, body);
      setNote({ ok: true, text: 'Saved as a hand correction (it wins over CoinGecko from now on). Metrics and segments pick it up at the next metrics run.' });
      await queryClient.invalidateQueries({ queryKey: ['data', 'tokens'] });
    } catch (e) {
      setNote({ ok: false, text: describeError(e) });
    }
  };

  const cell = (row: Record<string, unknown>, col: string) => {
    const v = row[col];
    const mint = typeof row.mint === 'string' ? row.mint : null;
    if (editable && mint && col === catCol) {
      return (
        <select value={typeof v === 'string' ? v : ''} aria-label="Category" onChange={(e) => void patch(mint, { category: e.target.value || null })}>
          <option value="">—</option>
          {catalog?.categories.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
        </select>
      );
    }
    if (editable && mint && col === spamCol) return <input type="checkbox" className="inline" checked={!!v} aria-label="Spam" onChange={(e) => void patch(mint, { isSpam: e.target.checked })} />;
    if (v === null || v === undefined || v === '') return <span className="muted">—</span>;
    if (typeof v === 'boolean') return v ? 'yes' : '—';
    if (Array.isArray(v)) return v.map(String).join(', ');
    if (typeof v === 'object') return <code className="small">{JSON.stringify(v)}</code>;
    const s = String(v);
    if (/^(txHash|tx_hash|signature)$/i.test(col) && isBase58(s, 64, 90)) return <Addr value={s} kind="tx" />;
    if (/(mint|Mint)$/.test(col) && isBase58(s)) return <Addr value={s} kind="token" />;
    if (/(address|wallet|counterparty|owner)$/i.test(col) && isBase58(s)) return <Addr value={s} />;
    if (/^(wallets|addresses)$/i.test(col)) return s;
    if (col === 'syncStatus' || col === 'sync_status') return <span className={`tag sync-${s}`}>{syncLabel(s)}</span>;
    if (col === 'sizeBand' || col === 'size_band') return bandLabel(s);
    if (col === 'source') return sourceLabel(s);
    if (CATEGORY_COLS.includes(col) || col === 'topCategory' || col === 'top_category') return categoryLabel(s);
    if (isUsd(col)) return usd(v);
    if (isTime(col) && !Number.isNaN(Date.parse(s))) return dateTime(s);
    if (isNum(col, v)) return num(Number(v));
    return s;
  };

  const openPerson = (row: Record<string, unknown>) => {
    const id = Number(row.personId ?? row.person_id ?? (tab === 'people' ? row.id : NaN));
    if (Number.isInteger(id) && id > 0) go({ kind: 'person', id });
  };
  const clickable = tab === 'people' || columns.includes('personId') || columns.includes('person_id');

  return (
    <>
      <PageHead title="Data" sub="The tables behind the analytics, as synced from CoinGecko: browse, search, and (for admins) correct a token's category or spam flag." />
      <div className="row" style={{ marginBottom: 12 }}>
        <Seg value={tab} onChange={(t) => { go({ kind: 'data', tab: t }); setPage(1); setSearch(''); }} label="Table" options={TABS} />
      </div>
      <section className="card">
        <div className="row between">
          <h2 className="flush">{TABS.find(([k]) => k === tab)?.[1] ?? tab} {d && <span className="muted small">{num(d.total)} rows</span>}</h2>
          <input type="search" className="search" placeholder={tab === 'tokens' ? 'Symbol, name or mint' : 'Search (address, label, symbol…)'} value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} aria-label="Search" />
        </div>
        {editable && <p className="muted small">Category and spam cells are editable.</p>}
        <Note note={note} onClose={() => setNote(null)} />
        <ErrorLine error={res.error} what="Could not load the table" />
        {d && (
          <div className="table-wrap"><table className="data">
            <thead><tr>{columns.map((c) => <th key={c} className={isUsd(c) ? 'num' : ''}>{words(c)}</th>)}</tr></thead>
            <tbody className={res.isFetching ? 'stale' : ''}>{d.rows.map((r, i) => (
              <tr key={i} className={clickable ? 'click' : (r[spamCol ?? ''] ? 'dim' : '')} onClick={clickable ? () => openPerson(r) : undefined}>
                {columns.map((c) => <td key={c} className={isUsd(c) || isNum(c, r[c]) ? 'num' : ''} onClick={editable && (c === catCol || c === spamCol) ? (e) => e.stopPropagation() : undefined}>{cell(r, c)}</td>)}
              </tr>
            ))}</tbody>
          </table></div>
        )}
        {d && !d.rows.length && <Empty>No rows{q ? ' match this search' : ' yet: the nightly jobs fill this table'}.</Empty>}
        <Pager page={page} pages={pages} onPage={setPage} busy={res.isFetching} />
      </section>
    </>
  );
}
