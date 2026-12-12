import type { RuleGroup } from '@finscope/contracts';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import { groupPeople, queryPeople, saveSegment, trackPeople } from '../api';
import { ColumnPicker } from '../components/ColumnPicker';
import { RuleBuilder } from '../components/RuleBuilder';
import { Empty, ErrorLine, InlinePrompt, KindBadge, Note, PageHead, Pager, Seg, SortTh } from '../components/ui';
import { describeError } from '../List';
import { byType, download, isBase58, isNumericType, num, parseField, short, sourceLabel } from '../lib/format';
import { useCatalog, useDebounced, useNav, useSessionState } from '../lib/hooks';
import { collectPeople, EXPORT_LIMIT, peopleCsv } from '../lib/people';
import { cleanRule, emptyRule, ruleComplete } from '../lib/rule';

type Scope = 'all' | 'app' | 'tracked';
const SIZE = 50;
const DEFAULT_COLUMNS = ['portfolio_usd', 'volume_usd_365d', 'tx_count', 'net_pnl_usd', 'size_band', 'top_category', 'last_seen'];

/**
 * People: everyone the analytics knows (app accounts and tracked Solana wallets), filtered by a rule, with columns
 * from the catalog. Reads only, so the jury can use all of it; saving a segment and tracking wallets are admin only.
 */
export function People({ initialRule }: { initialRule?: RuleGroup }) {
  const { go, admin } = useNav();
  const { catalog, byKey, metricLabel, valueLabel } = useCatalog();
  const [rule, setRule] = useSessionState<RuleGroup>('console.people.rule', emptyRule);
  const [columns, setColumns] = useSessionState<string[]>('console.people.columns', () => []);
  const [sort, setSort] = useSessionState<{ field: string; dir: 'asc' | 'desc' }>('console.people.sort', () => ({ field: 'volume_usd_365d', dir: 'desc' }));
  const [scope, setScope] = useSessionState<Scope>('console.people.scope', () => 'all');
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [grouping, setGrouping] = useState(false);
  const [naming, setNaming] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: ReactNode } | null>(null);
  const [exporting, setExporting] = useState<string | null>(null);

  // a rule handed over from Segments (or a person's page) replaces the one on screen
  useEffect(() => { if (initialRule) setRule(initialRule); }, [initialRule, setRule]);
  // first visit: the default columns the catalog has
  useEffect(() => {
    if (catalog && !columns.length) setColumns(DEFAULT_COLUMNS.filter((c) => byKey[c]));
  }, [catalog, byKey, columns.length, setColumns]);
  useEffect(() => setPage(1), [rule, search, sort, scope]);
  // a removed column cannot stay the sort: fall back to the first column
  useEffect(() => {
    if (columns.length && !columns.includes(sort.field)) setSort({ field: columns[0]!, dir: 'desc' });
  }, [columns, sort.field, setSort]);

  const body = { rule: cleanRule(rule), columns, sort: sort.field, dir: sort.dir, page, size: SIZE, q: search.trim() || null, scope };
  const sent = useDebounced(body, 350);
  const ready = ruleComplete(sent.rule) && sent.columns.length > 0;
  const res = useQuery({
    queryKey: ['people', sent],
    queryFn: () => queryPeople(sent),
    enabled: ready,
    placeholderData: keepPreviousData,
  });
  const pages = res.data ? Math.max(1, Math.ceil(res.data.total / SIZE)) : 1;

  const save = async (name: string) => {
    await saveSegment(0, { name, rule: cleanRule(rule) });
    setNaming(false);
    setNote({ ok: true, text: <>Saved as “{name}”. <button className="link" onClick={() => go({ kind: 'segments' })}>Open Segments</button> to turn it into a campaign.</> });
  };

  const exportCsv = async () => {
    setExporting('Starting…');
    try {
      const { rows, total } = await collectPeople(
        (p, size) => queryPeople({ ...body, page: p, size }),
        (done, of) => setExporting(`Exporting ${num(done)} of ${num(of)}…`),
      );
      download(`finorbit-people-${new Date().toISOString().slice(0, 10)}.csv`, peopleCsv(columns, rows));
      setNote({ ok: true, text: total > EXPORT_LIMIT ? `Exported the first ${num(EXPORT_LIMIT)} of ${num(total)} people (sorted as on screen).` : `Exported ${num(rows.length)} people.` });
    } catch (e) {
      setNote({ ok: false, text: `Export failed: ${describeError(e)}` });
    } finally {
      setExporting(null);
    }
  };

  const columnLabel = (c: string) => { const p = parseField(c); return metricLabel(p.metric, p.param); };
  return (
    <>
      <PageHead title="People" sub="App accounts and Solana wallets tracked through CoinGecko. Describe who you are looking for, pick the columns, sort, export or save the rule as a segment." />

      <section className="card">
        <h2 className="flush">Who</h2>
        <RuleBuilder value={rule} onChange={setRule} />
        <div className="row actions">
          <Seg value={scope} onChange={setScope} label="Scope" options={[['all', 'Everyone'], ['app', 'App accounts'], ['tracked', 'Tracked wallets']]} />
          <span className="grow" />
          <button className="ghost" onClick={() => setGrouping(!grouping)} aria-expanded={grouping}>{grouping ? 'Hide grouping' : 'Group by…'}</button>
          <button className="ghost" disabled={!ready || !!exporting || !res.data?.total} onClick={() => void exportCsv()} title={`Up to ${num(EXPORT_LIMIT)} rows, built in the browser`}>
            {exporting ?? 'Export CSV'}
          </button>
          {admin && <button disabled={!rule.rules.length || naming || !ruleComplete(rule)} onClick={() => { setNaming(true); setNote(null); }}>Save as segment</button>}
        </div>
        {naming && (
          <InlinePrompt label="Segment name" placeholder="e.g. Meme buyers, last 30 days" submit="Save segment" onCancel={() => setNaming(false)} onSubmit={save}
            check={(v) => (v.length < 2 ? 'At least 2 characters' : v.length > 80 ? 'At most 80 characters' : null)} />
        )}
        <Note note={note} onClose={() => setNote(null)} />
      </section>

      {grouping && <GroupPanel rule={sent.rule} scope={scope} ready={ruleComplete(sent.rule)} />}

      <section className="card">
        <div className="row between">
          <h2 className="flush">
            {res.data ? <>{num(res.data.total)} {res.data.total === 1 ? 'person' : 'people'} <span className="muted small">· {num(res.data.appUsers)} with an app account</span></> : 'Results'}
          </h2>
          <input type="search" className="search" placeholder="Search a name or wallet address" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search people" />
        </div>
        <ColumnPicker columns={columns} onChange={setColumns} />
        {!ruleComplete(rule) && <p className="muted small">Finish the rule (every condition needs a value) to see who matches.</p>}
        <ErrorLine error={res.error} what="Could not run the query" />
        <div className="table-wrap">
          <table className="people">
            <thead>
              <tr>
                <th>Person</th>
                <th className="num">Wallets</th>
                {columns.map((c) => {
                  const m = byKey[parseField(c).metric];
                  return <SortTh key={c} label={columnLabel(c)} field={c} sort={sort.field} dir={sort.dir} onSort={(field, dir) => setSort({ field, dir })} numeric={isNumericType(m?.type)} title={m?.desc} />;
                })}
              </tr>
            </thead>
            <tbody className={res.isFetching ? 'stale' : ''}>
              {res.data?.rows.map((r) => (
                <tr key={r.personId} className="click" onClick={() => go({ kind: 'person', id: r.personId, rule: cleanRule(rule) })}>
                  <td>
                    <button className="link" onClick={(e) => { e.stopPropagation(); go({ kind: 'person', id: r.personId, rule: cleanRule(rule) }); }}>{r.label || `#${r.personId}`}</button>{' '}
                    <KindBadge kind={r.kind} />
                    <div className="muted small">{r.kind === 'tracked' ? sourceLabel(r.source) : `account #${r.userId ?? '—'}`}{r.wallets[0] ? ` · ${short(r.wallets[0])}` : ''}</div>
                  </td>
                  <td className="num">{r.wallets.length}</td>
                  {columns.map((c) => {
                    const m = byKey[parseField(c).metric];
                    return <td key={c} className={isNumericType(m?.type) ? 'num' : ''}>{byType(m?.type, r.values[c], valueLabel)}</td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          {res.data && !res.data.rows.length && <Empty>Nobody matches. Loosen a condition, or switch the scope to everyone.</Empty>}
          {res.isLoading && ready && <p className="muted">Running the query…</p>}
        </div>
        <Pager page={page} pages={pages} onPage={setPage} busy={res.isFetching} />
      </section>

      {admin && <TrackPanel />}
    </>
  );
}

const GROUP_BY: [string, string][] = [
  ['size_band', 'Size band'], ['top_category', 'Top category'], ['top_protocol', 'Top DEX'], ['source', 'Source'],
  ['wallet_count', 'Number of wallets'], ['active_months', 'Active months'],
  ['category', 'Token category (people who bought it)'], ['txtype', 'Tx type (people who made one)'], ['protocol', 'DEX (people who used it)'],
];

/** People per value of a field, with the sum and median of a metric. */
function GroupPanel({ rule, scope, ready }: { rule: RuleGroup; scope: Scope; ready: boolean }) {
  const { catalog, byKey, valueLabel, categoryLabel } = useCatalog();
  const [by, setBy] = useState('size_band');
  const [metric, setMetric] = useState('portfolio_usd');
  const res = useQuery({ queryKey: ['people-group', rule, by, metric, scope], queryFn: () => groupPeople({ rule, by, metric, scope }), enabled: ready });
  const numeric = catalog?.metrics.filter((m) => !m.family && isNumericType(m.type)) ?? [];
  const type = byKey[metric]?.type;
  const max = Math.max(1, ...(res.data?.groups.map((g) => g.people) ?? []));
  const label = (k: string) => (by === 'category' ? categoryLabel(k) : by === 'source' ? sourceLabel(k) : valueLabel(k));
  return (
    <section className="card">
      <div className="row">
        <h2 className="flush">Group by</h2>
        <select value={by} onChange={(e) => setBy(e.target.value)} aria-label="Group by" style={{ width: 'auto' }}>{GROUP_BY.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <span className="muted">with the sum and median of</span>
        <select value={metric} onChange={(e) => setMetric(e.target.value)} aria-label="Metric" style={{ width: 'auto' }}>{numeric.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}</select>
      </div>
      <ErrorLine error={res.error} what="Could not group" />
      <div className="table-wrap">
        <table>
          <thead><tr><th>Group</th><th className="num">People</th><th className="bar-col" /><th className="num">Sum</th><th className="num">Median</th></tr></thead>
          <tbody>{res.data?.groups.map((g) => (
            <tr key={g.key}>
              <td>{g.key === '' ? '—' : label(g.key)}</td>
              <td className="num">{num(g.people)}</td>
              <td className="bar-col"><span className="bar" style={{ width: `${(g.people / max) * 100}%` }} /></td>
              <td className="num">{byType(type, g.sum)}</td>
              <td className="num">{byType(type, g.median)}</td>
            </tr>
          ))}</tbody>
        </table>
        {res.data && !res.data.groups.length && <Empty>No groups: nobody matches.</Empty>}
      </div>
    </section>
  );
}

/** Admin only: add Solana wallets to the tracked population, by address or from CoinGecko. */
function TrackPanel() {
  const queryClient = useQueryClient();
  const [how, setHow] = useState<'source' | 'addresses'>('source');
  const [source, setSource] = useState<'active_traders' | 'top_holders' | 'top_traders'>('top_holders');
  const [mint, setMint] = useState('');
  const [limit, setLimit] = useState(20);
  const [addresses, setAddresses] = useState('');
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const list = addresses.split(/[\s,;]+/).map((a) => a.trim()).filter(Boolean);
  const bad = list.filter((a) => !isBase58(a));
  const needsMint = source !== 'active_traders';
  const ok = how === 'addresses' ? list.length > 0 && list.length <= 200 && !bad.length : !needsMint || isBase58(mint.trim());
  const submit = async () => {
    setBusy(true);
    setNote(null);
    try {
      const r = how === 'addresses'
        ? await trackPeople({ addresses: list, label: label.trim() || null })
        : await trackPeople({ source, mint: needsMint ? mint.trim() : null, limit });
      setNote({ ok: true, text: `${num(r.added)} added, ${num(r.skipped)} skipped (already known or bot-like). Their data arrives with the next sync (System → Sync wallets).` });
      await queryClient.invalidateQueries({ queryKey: ['people'] });
    } catch (e) {
      setNote({ ok: false, text: describeError(e) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <details className="card">
      <summary><strong>Track more wallets</strong> <span className="muted small">add Solana wallets to the tracked population</span></summary>
      <div className="row" style={{ marginTop: 10 }}>
        <Seg value={how} onChange={setHow} label="How" options={[['source', 'From CoinGecko'], ['addresses', 'By address']]} />
      </div>
      {how === 'source' ? (
        <div className="grid" style={{ marginTop: 10 }}>
          <label>Source
            <select value={source} onChange={(e) => setSource(e.target.value as typeof source)}>
              <option value="top_holders">Top holders of a token</option>
              <option value="top_traders">Top traders of a token</option>
              <option value="active_traders">Active traders of trending pools</option>
            </select>
          </label>
          {needsMint && <label>Token mint<input value={mint} onChange={(e) => setMint(e.target.value)} placeholder="JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN" spellCheck={false} /></label>}
          <label>How many (1–100)<input type="number" min={1} max={100} value={limit} onChange={(e) => setLimit(Math.min(100, Math.max(1, Number(e.target.value) || 1)))} /></label>
        </div>
      ) : (
        <div className="grid" style={{ marginTop: 10 }}>
          <label>Wallet addresses (one per line, up to 200)<textarea value={addresses} onChange={(e) => setAddresses(e.target.value)} spellCheck={false} placeholder={'9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM\n…'} /></label>
          <label>Label (optional)<input value={label} maxLength={80} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Hackathon demo wallets" /></label>
        </div>
      )}
      {bad.length > 0 && <p className="error">Not Solana addresses: {bad.slice(0, 3).join(', ')}{bad.length > 3 ? '…' : ''}</p>}
      <div className="row" style={{ marginTop: 10 }}><button disabled={busy || !ok} onClick={() => void submit()}>{busy ? 'Adding…' : 'Track'}</button></div>
      <Note note={note} />
    </details>
  );
}
