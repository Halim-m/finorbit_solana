import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { getOverview } from '../api';
import { AreaChart, ChartCard, dayPoint, Donut, HBars } from '../components/charts';
import { Addr, Empty, ErrorLine, Loading, PageHead, Seg, Stat } from '../components/ui';
import { CG_URL } from '../List';
import { ago, bandLabel, dateTime, num, pct, syncLabel, usd } from '../lib/format';
import { useCatalog, useNav } from '../lib/hooks';

const TX_LABEL: Record<string, string> = { swap: 'Swaps', transfer: 'Transfers' };
const SYNC_ORDER = ['ok', 'pending', 'error', 'skipped_bot'];
const syncRank = (s: string) => (SYNC_ORDER.includes(s) ? SYNC_ORDER.indexOf(s) : 99);

/** What the analytics holds and how fresh it is: counts, sync state and the shape of the data. */
export function Overview() {
  const { go, admin } = useNav();
  const { categoryLabel } = useCatalog();
  const res = useQuery({ queryKey: ['overview'], queryFn: getOverview, refetchInterval: 60_000 });
  const [series, setSeries] = useState<'trades' | 'volume'>('trades');
  const o = res.data;
  if (res.error && !o) return <><PageHead title="Overview" /><ErrorLine error={res.error} what="Could not load the overview" /></>;
  if (!o) return <><PageHead title="Overview" /><Loading /></>;
  const c = o.counts;
  const f = o.freshness;
  const syncTotal = o.syncStatus.reduce((s, x) => s + x.wallets, 0);
  const sync = [...o.syncStatus].sort((a, b) => syncRank(a.status) - syncRank(b.status));
  return (
    <>
      <PageHead title="Overview" sub={<>Solana people and their onchain behaviour, from <a href={CG_URL} target="_blank" rel="noreferrer">CoinGecko</a> wallet data. Refreshed nightly; updates every minute here.</>}>
        <button className="ghost" onClick={() => go({ kind: 'people' })}>Explore people →</button>
      </PageHead>
      {c.people === 0 && (
        <div className="card notice">
          <strong>No analytics data yet.</strong> The nightly jobs fill it: mirror app accounts, discover tracked wallets through CoinGecko, sync their
          trades, transfers and PnL, price the tokens, take the daily holdings close, compute the metrics.{' '}
          {admin ? <button className="small" onClick={() => go({ kind: 'system' })}>Run the jobs on System</button> : 'See System for the jobs and their last runs.'}
        </div>
      )}
      <section className="stats-grid">
        <Stat label="People" value={num(c.people)} hint="App accounts plus Solana wallets tracked through CoinGecko" />
        <Stat label="App accounts" value={num(c.appUsers)} hint="People with a Finorbit account (only they can be assigned to campaigns)" />
        <Stat label="Tracked wallets" value={num(c.trackedPeople)} hint="Real Solana wallets found through CoinGecko (active traders, top holders and top traders)" />
        <Stat label="Wallets" value={num(c.wallets)} hint="Every wallet synced, across all people" />
        <Stat label="Trades" value={num(c.trades)} hint="Swaps from CoinGecko wallet trades" />
        <Stat label="Transfers" value={num(c.transfers)} hint="Token transfers in and out" />
        <Stat label="Tokens" value={num(c.tokens)} hint="Every mint seen, priced and categorised" />
        <Stat label="Segments" value={num(c.segments)} hint="Saved rules" />
        <Stat label="Campaigns" value={num(c.campaigns)} />
      </section>

      <div className="hero">
        <ChartCard title="Daily trading" hint="last 120 days, every synced wallet" actions={
          <Seg value={series} onChange={setSeries} label="Series" options={[['trades', 'Trades'], ['volume', 'Volume']]} />
        }>
          <AreaChart data={o.charts.dailyTrades.map((d) => dayPoint(d.day, series === 'trades' ? d.trades : d.volumeUsd))}
            format={series === 'trades' ? (v) => `${num(v)} trades` : usd} prefix={series === 'volume' ? '$' : ''} empty="No trades synced yet." />
        </ChartCard>
        <ChartCard title="What people do" hint="transactions by type">
          <Donut slices={o.charts.txTypes.map((t) => ({ label: TX_LABEL[t.key] ?? t.key, value: t.count }))} sub="transactions" />
        </ChartCard>
      </div>

      <div className="two">
        <ChartCard title="Top DEXes" hint="trades (volume on hover)">
          <HBars rows={o.charts.protocols.slice(0, 10).map((p) => ({ name: p.key || 'unknown', value: p.count, sub: usd(p.volumeUsd) }))} />
        </ChartCard>
        <ChartCard title="Holdings by category" hint="latest close, USD, spam left out">
          <Donut slices={o.charts.categories.map((x) => ({ label: categoryLabel(x.key || 'uncategorised'), value: x.valueUsd }))} format={usd} sub="held" />
        </ChartCard>
      </div>

      <div className="two">
        <ChartCard title="Size bands" hint="people by portfolio value">
          <HBars rows={o.charts.sizeBands.map((b) => ({ name: bandLabel(b.key), value: b.people }))} format={(v) => `${num(v)}`} />
        </ChartCard>
        <ChartCard title="USD coverage" hint="share of a person's trades CoinGecko could price">
          <HBars rows={o.charts.coverage.map((b) => ({ name: b.bucket, value: b.people }))} />
          <p className="muted small">People with low coverage read low on $ filters: their unpriced trades count as zero.</p>
        </ChartCard>
      </div>

      <div className="two">
        <section className="card">
          <h2>Freshness</h2>
          <dl className="kv">
            <dt>Last wallet sync</dt><dd title={dateTime(f.lastSync)}>{ago(f.lastSync)}</dd>
            <dt>Last holdings close</dt><dd title={dateTime(f.lastSnapshot)}>{ago(f.lastSnapshot)}</dd>
            <dt>Metrics computed</dt><dd title={dateTime(f.metricsAt)}>{ago(f.metricsAt)}</dd>
            <dt>Trades priced in USD</dt><dd>{pct(f.pricedTradesPct)}</dd>
            <dt>Tokens with a category</dt><dd>{num(f.tokensCategorised)} of {num(c.tokens)}</dd>
            <dt>Tokens marked spam</dt><dd>{num(f.tokensSpam)}</dd>
            <dt>Tokens corrected by hand</dt><dd>{num(f.tokensManual)}</dd>
          </dl>
        </section>
        <section className="card">
          <h2>Wallet sync</h2>
          {sync.length === 0 ? <Empty>No wallets yet.</Empty> : (
            <>
              <div className="stack-bar" role="img" aria-label="Wallets by sync state">
                {sync.map((s) => <span key={s.status} className={`seg-${s.status}`} style={{ flexGrow: s.wallets }} title={`${syncLabel(s.status)}: ${num(s.wallets)}`} />)}
              </div>
              <table>
                <tbody>{sync.map((s) => (
                  <tr key={s.status}><td><span className={`tag sync-${s.status}`}>{syncLabel(s.status)}</span></td><td className="num">{num(s.wallets)}</td><td className="num muted">{syncTotal ? pct(s.wallets / syncTotal) : '—'}</td></tr>
                ))}</tbody>
              </table>
              <p className="muted small">Skipped (bot): wallets trading 100+ times a day are not synced further.</p>
            </>
          )}
        </section>
      </div>

      {o.syncErrors.length > 0 && (
        <section className="card">
          <h2>Sync errors <span className="muted">({o.syncErrors.length})</span></h2>
          <div className="table-wrap"><table>
            <thead><tr><th>Wallet</th><th>Error</th><th>When</th></tr></thead>
            <tbody>{o.syncErrors.map((e, i) => (
              <tr key={`${e.address}-${i}`}><td><Addr value={e.address} /></td><td className="small">{e.error}</td><td className="small">{ago(e.at)}</td></tr>
            ))}</tbody>
          </table></div>
        </section>
      )}
    </>
  );
}
