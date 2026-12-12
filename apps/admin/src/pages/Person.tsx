import type { PersonDetail, RuleGroup } from '@finscope/contracts';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { explainPerson, getPerson, getPersonActivity, patchToken } from '../api';
import { AreaChart, ChartCard, dayPoint, Donut } from '../components/charts';
import { RuleBuilder } from '../components/RuleBuilder';
import { Addr, Empty, ErrorLine, KindBadge, Loading, Meter, Note, PageHead, Pager, Seg, Stat } from '../components/ui';
import { describeError } from '../List';
import { ago, byType, dateTime, num, score, short, sourceLabel, syncLabel, usd } from '../lib/format';
import { useCatalog, useDebounced, useNav } from '../lib/hooks';
import { countConditions, emptyRule, ruleComplete } from '../lib/rule';

const CARDS = [
  'portfolio_usd', 'volume_usd_365d', 'total_volume_usd', 'net_pnl_usd', 'realized_pnl_usd', 'win_rate_pct', 'buying_power_usd', 'dry_powder_usd',
  'tx_count', 'tokens_traded', 'distinct_tokens_held', 'wallet_age_days', 'active_months', 'size_band', 'top_category', 'top_protocol', 'last_seen', 'usd_coverage_pct',
];

/** One person: what they hold and do on Solana, their scores, and whether they match a rule. */
export function Person({ id, rule }: { id: number; rule?: RuleGroup }) {
  const { go } = useNav();
  const { byKey, valueLabel, categoryLabel } = useCatalog();
  const res = useQuery({ queryKey: ['person', id], queryFn: () => getPerson(id) });
  const back = <button className="ghost small" onClick={() => go({ kind: 'people' })}>← People</button>;
  if (res.isLoading) return <>{back}<Loading /></>;
  if (res.error || !res.data) return <>{back}<ErrorLine error={res.error} what="Could not load this person" /></>;
  const d = res.data;
  const p = d.person;
  const cards = CARDS.filter((k) => byKey[k] || k in d.metrics);
  return (
    <>
      {back}
      <PageHead title={<>{p.label || `Person #${p.personId}`} <KindBadge kind={p.kind} /></>}
        sub={<>{p.kind === 'app' ? `App account #${p.userId ?? '—'}` : sourceLabel(p.source)} · {p.wallets.length} wallet{p.wallets.length === 1 ? '' : 's'} · person #{p.personId}</>} />
      {Object.keys(d.metrics).length === 0 && <div className="card notice">No metrics yet for this person: they appear after the next sync and metrics run.</div>}

      <section className="stats-grid">
        {cards.map((k) => <Stat key={k} label={byKey[k]?.label ?? k} hint={byKey[k]?.desc} value={byType(byKey[k]?.type, d.metrics[k], valueLabel)} />)}
      </section>

      <section className="card">
        <h2 className="flush">Scores <span className="muted small">0 = not at all, 1 = fully</span></h2>
        {d.scores.length === 0 ? <Empty>No scores yet.</Empty> : (
          <div className="scores">
            {d.scores.map((s) => (
              <div key={s.key} className="score" title={s.desc}>
                <span>{s.label}</span>
                <Meter value={s.value} label={s.label} />
                <b>{score(s.value)}</b>
                <small className="muted">{s.desc}</small>
              </div>
            ))}
          </div>
        )}
      </section>

      <div className="hero">
        <ChartCard title="Portfolio value" hint="daily close, all wallets">
          <AreaChart data={d.history.map((h) => dayPoint(h.day, h.valueUsd))} format={usd} prefix="$" empty="A history needs at least two daily closes." />
        </ChartCard>
        <ChartCard title="Allocation" hint="latest close, by category">
          <Donut slices={d.allocation.map((a) => ({ label: categoryLabel(a.category || 'uncategorised'), value: a.valueUsd }))} format={usd} sub="held" empty="Nothing held at the last close." />
        </ChartCard>
      </div>

      <Explain personId={p.personId} initial={rule} />

      <section className="card">
        <h2 className="flush">Wallets</h2>
        <div className="table-wrap"><table>
          <thead><tr><th>Address</th><th>Sync</th><th>Last synced</th><th>First activity seen</th><th>Error</th></tr></thead>
          <tbody>{d.wallets.map((w) => (
            <tr key={w.address}>
              <td><Addr value={w.address} full /></td>
              <td><span className={`tag sync-${w.syncStatus}`}>{syncLabel(w.syncStatus)}</span></td>
              <td title={dateTime(w.lastSyncedAt)}>{ago(w.lastSyncedAt)}</td>
              <td>{byType('date', w.firstSeenAt)}</td>
              <td className="small">{w.syncError ?? ''}</td>
            </tr>
          ))}</tbody>
        </table></div>
        {d.wallets.length === 0 && <Empty>No wallet: an app account that has not proven a Solana wallet yet (every metric is zero).</Empty>}
      </section>

      <section className="card">
        <h2 className="flush">Token categories</h2>
        {d.categories.length === 0 ? <Empty>No category activity.</Empty> : (
          <div className="table-wrap"><table>
            <thead><tr><th>Category</th><th className="num">Tokens bought</th><th className="num">Tokens held</th><th className="num">Bought</th><th className="num">Sold</th><th className="num">Net invested</th><th className="num">Held now</th><th className="num">Buys / sells</th></tr></thead>
            <tbody>{[...d.categories].sort((a, b) => b.boughtUsd + b.heldUsd - (a.boughtUsd + a.heldUsd)).map((c) => (
              <tr key={c.category}>
                <td>{categoryLabel(c.category || 'uncategorised')}</td>
                <td className="num">{num(c.distinctBought)}</td><td className="num">{num(c.distinctHeld)}</td>
                <td className="num">{usd(c.boughtUsd)}</td><td className="num">{usd(c.soldUsd)}</td>
                <td className={`num ${c.netInvestedUsd < 0 ? 'neg' : ''}`}>{usd(c.netInvestedUsd)}</td><td className="num">{usd(c.heldUsd)}</td>
                <td className="num">{num(c.buyCount)} / {num(c.sellCount)}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </section>

      <div className="two">
        <section className="card"><h2 className="flush">Transaction types</h2><StatTable rows={d.txTypes} /></section>
        <section className="card"><h2 className="flush">DEXes</h2><StatTable rows={d.protocols} /></section>
      </div>

      <Holdings personId={p.personId} holdings={d.holdings} />

      <section className="card">
        <h2 className="flush">Profit and loss <span className="muted small">per token, CoinGecko PnL</span></h2>
        {d.pnl.length === 0 ? <Empty>No PnL from CoinGecko for these wallets.</Empty> : (
          <div className="table-wrap"><table>
            <thead><tr><th>Token</th><th className="num">Realized</th><th className="num">Unrealized</th><th className="num">Buys / sells</th></tr></thead>
            <tbody>{[...d.pnl].sort((a, b) => Math.abs(b.realizedUsd ?? 0) + Math.abs(b.unrealizedUsd ?? 0) - Math.abs(a.realizedUsd ?? 0) - Math.abs(a.unrealizedUsd ?? 0)).map((x) => (
              <tr key={x.mint}>
                <td><b>{x.symbol || short(x.mint)}</b> <Addr value={x.mint} kind="token" /></td>
                <td className={`num ${pnlClass(x.realizedUsd)}`}>{usd(x.realizedUsd)}</td>
                <td className={`num ${pnlClass(x.unrealizedUsd)}`}>{usd(x.unrealizedUsd)}</td>
                <td className="num">{num(x.buys)} / {num(x.sells)}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </section>

      <section className="card">
        <h2 className="flush">Counterparties <span className="muted small">who they transfer with most</span></h2>
        {d.counterparties.length === 0 ? <Empty>No transfers.</Empty> : (
          <div className="table-wrap"><table>
            <thead><tr><th>Address</th><th className="num">Transfers</th><th className="num">Value</th><th>Last</th></tr></thead>
            <tbody>{d.counterparties.map((c) => (
              <tr key={c.address}><td><Addr value={c.address} /></td><td className="num">{num(c.transfers)}</td><td className="num">{usd(c.valueUsd)}</td><td title={dateTime(c.lastAt)}>{ago(c.lastAt)}</td></tr>
            ))}</tbody>
          </table></div>
        )}
      </section>

      <Activity personId={p.personId} />
    </>
  );
}

const pnlClass = (v: number | null) => (v === null || v === 0 ? '' : v > 0 ? 'pos' : 'neg');

function StatTable({ rows }: { rows: PersonDetail['txTypes'] }) {
  if (!rows.length) return <Empty>Nothing recorded.</Empty>;
  return (
    <div className="table-wrap"><table>
      <thead><tr><th /><th className="num">Txs</th><th className="num">Volume</th><th className="num">Txs 365d</th><th className="num">Volume 365d</th></tr></thead>
      <tbody>{[...rows].sort((a, b) => b.txCount - a.txCount).map((r) => (
        <tr key={r.key}>
          <td>{r.label || r.key || 'unknown'}</td>
          <td className="num">{num(r.txCount)}</td><td className="num">{usd(r.volumeUsd)}</td>
          <td className="num">{num(r.txCount365d)}</td><td className="num">{usd(r.volumeUsd365d)}</td>
        </tr>
      ))}</tbody>
    </table></div>
  );
}

/** Does this person match a rule? Condition by condition, with the person's actual value next to each. */
function Explain({ personId, initial }: { personId: number; initial?: RuleGroup }) {
  const { valueLabel } = useCatalog();
  const [rule, setRule] = useState<RuleGroup>(initial ?? emptyRule());
  const sent = useDebounced(rule, 400);
  const ready = countConditions(sent) > 0 && ruleComplete(sent);
  const res = useQuery({ queryKey: ['explain', personId, sent], queryFn: () => explainPerson(personId, sent), enabled: ready, placeholderData: keepPreviousData });
  return (
    <section className="card">
      <h2 className="flush">Does this person match…</h2>
      <p className="muted small">Build or paste a rule (the one from People comes along); each condition shows this person&apos;s actual value, so you can check the data behind a segment.</p>
      <RuleBuilder value={rule} onChange={setRule} />
      <ErrorLine error={res.error} what="Could not check the rule" />
      {ready && res.data && (
        <div className={`explain ${res.data.matches ? 'pass' : 'fail'}`}>
          <p className="verdict">{res.data.matches ? '✓ Matches this rule' : '✗ Does not match this rule'}</p>
          <ul>
            {res.data.conditions.map((c, i) => (
              <li key={i} className={c.pass ? 'pass' : 'fail'}>
                <span className="mark" aria-label={c.pass ? 'passes' : 'fails'}>{c.pass ? '✓' : '✗'}</span>
                <code>{c.text}</code>
                <span className="actual">actual: <b>{Array.isArray(c.actual) ? c.actual.map((x) => valueLabel(String(x))).join(', ') || '—' : typeof c.actual === 'number' ? num(c.actual) : c.actual === null ? '—' : valueLabel(String(c.actual))}</b></span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

/** Latest close per token and wallet. Admins correct a token's category or spam flag here (it wins over CoinGecko). */
function Holdings({ personId, holdings }: { personId: number; holdings: PersonDetail['holdings'] }) {
  const { admin } = useNav();
  const { catalog, categoryLabel } = useCatalog();
  const queryClient = useQueryClient();
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [showSpam, setShowSpam] = useState(false);
  const [all, setAll] = useState(false);
  const patch = async (mint: string, body: { category?: string | null; isSpam?: boolean }) => {
    setNote(null);
    try {
      await patchToken(mint, body);
      setNote({ ok: true, text: 'Saved. Metrics and segments pick it up at the next metrics run (System → Metrics).' });
      await queryClient.invalidateQueries({ queryKey: ['person', personId] });
    } catch (e) {
      setNote({ ok: false, text: describeError(e) });
    }
  };
  const spam = holdings.filter((h) => h.isSpam).length;
  const sorted = [...holdings].filter((h) => showSpam || !h.isSpam).sort((a, b) => (b.valueUsd ?? 0) - (a.valueUsd ?? 0));
  const FIRST = 25;
  const shown = all ? sorted : sorted.slice(0, FIRST);
  return (
    <section className="card">
      <div className="row between">
        <h2 className="flush">Holdings <span className="muted small">latest close</span></h2>
        {spam > 0 && <label className="check"><input type="checkbox" checked={showSpam} onChange={(e) => setShowSpam(e.target.checked)} /> show {spam} spam token{spam === 1 ? '' : 's'}</label>}
      </div>
      {admin && <p className="muted small">Category and spam can be corrected by hand; a hand correction wins over CoinGecko from then on.</p>}
      <Note note={note} onClose={() => setNote(null)} />
      {shown.length === 0 ? <Empty>Nothing held at the last close.</Empty> : (
        <div className="table-wrap"><table>
          <thead><tr><th>Token</th><th>Wallet</th><th className="num">Amount</th><th className="num">Price</th><th className="num">Value</th><th className="num">Liquidity</th><th>Category</th><th>Spam</th></tr></thead>
          <tbody>{shown.map((h) => (
            <tr key={`${h.wallet}-${h.mint}`} className={h.isSpam ? 'dim' : ''}>
              <td><b>{h.symbol || '?'}</b> <Addr value={h.mint} kind="token" /></td>
              <td><Addr value={h.wallet} /></td>
              <td className="num">{num(Number(h.amount))}</td>
              <td className="num">{usd(h.priceUsd)}</td>
              <td className="num">{usd(h.valueUsd)}</td>
              <td className="num">{usd(h.liquidityUsd)}</td>
              <td>{admin ? (
                <select value={h.category ?? ''} aria-label={`${h.symbol} category`} onChange={(e) => void patch(h.mint, { category: e.target.value || null })}>
                  <option value="">—</option>
                  {catalog?.categories.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
                </select>
              ) : (h.category ? categoryLabel(h.category) : <span className="muted">—</span>)}</td>
              <td>{admin ? <input type="checkbox" className="inline" aria-label={`${h.symbol} is spam`} checked={h.isSpam} onChange={(e) => void patch(h.mint, { isSpam: e.target.checked })} /> : h.isSpam ? 'spam' : ''}</td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
      {sorted.length > FIRST && <p><button type="button" className="ghost" onClick={() => setAll((x) => !x)}>{all ? `Show the biggest ${FIRST}` : `Show all ${sorted.length} holdings`}</button></p>}
    </section>
  );
}

const ACTIVITY_SIZE = 50;

function Activity({ personId }: { personId: number }) {
  const [page, setPage] = useState(1);
  const [type, setType] = useState<'all' | 'swap' | 'transfer'>('all');
  const res = useQuery({
    queryKey: ['person-activity', personId, page, type],
    queryFn: () => getPersonActivity(personId, page, type === 'all' ? undefined : type),
    placeholderData: keepPreviousData,
  });
  const pages = res.data ? Math.max(1, Math.ceil(res.data.total / ACTIVITY_SIZE)) : 1;
  return (
    <section className="card">
      <div className="row between">
        <h2 className="flush">Activity {res.data && <span className="muted small">{num(res.data.total)} transactions</span>}</h2>
        <Seg value={type} onChange={(t) => { setType(t); setPage(1); }} label="Type" options={[['all', 'All'], ['swap', 'Swaps'], ['transfer', 'Transfers']]} />
      </div>
      <ErrorLine error={res.error} what="Could not load the activity" />
      <div className="table-wrap"><table>
        <thead><tr><th>When</th><th>Type</th><th>What</th><th className="num">Value</th><th>DEX</th><th>Wallet</th><th>Transaction</th></tr></thead>
        <tbody className={res.isFetching ? 'stale' : ''}>{res.data?.rows.map((t, i) => (
          <tr key={`${t.txHash}-${t.wallet}-${i}`}>
            <td title={dateTime(t.at)}>{dateTime(t.at)}</td>
            <td><span className={`tag ${t.type}`}>{t.type}</span></td>
            <td className="small">{t.summary}</td>
            <td className="num">{usd(t.valueUsd)}</td>
            <td>{t.protocol ?? '—'}</td>
            <td><Addr value={t.wallet} /></td>
            <td><Addr value={t.txHash} kind="tx" /></td>
          </tr>
        ))}</tbody>
      </table></div>
      {res.data && res.data.rows.length === 0 && <Empty>No activity synced.</Empty>}
      <Pager page={page} pages={pages} onPage={setPage} busy={res.isFetching} />
    </section>
  );
}
