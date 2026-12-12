import type { JobList } from '@finscope/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { getOverview, listJobs, runJob } from '../api';
import { Empty, ErrorLine, Loading, Note, PageHead, Stat } from '../components/ui';
import { describeError } from '../List';
import { ago, dateTime, duration, num } from '../lib/format';
import { useNav } from '../lib/hooks';

type Job = JobList['jobs'][number];

// jobs that write into the app (or run long): asked before they start
const CONFIRM: Record<string, string> = {
  'sync-owners': 'App accounts and their proven wallets are mirrored again; a wallet that moved to another account follows it.',
  profiles: "Every app account's “My profile” summary is rewritten.",
  leaderboards: "The app's metric leaderboards are rewritten from the current metrics.",
  tasks: 'Every hold-token task is checked on Solana mainnet and marked completed or broken in the app.',
  daily: 'The whole nightly order starts now. It takes a while and no other job can start until it ends.',
};
const STATE: Record<string, [string, string]> = { running: ['warn', 'running'], ok: ['sync-ok', 'ok'], error: ['bad', 'failed'] };

/** The jobs that fill the analytics: last runs, logs, the nightly schedule, and (admins) a Run button for each. */
export function System() {
  const { admin } = useNav();
  const queryClient = useQueryClient();
  const jobs = useQuery({ queryKey: ['jobs'], queryFn: listJobs, refetchInterval: (q) => (q.state.data?.running ? 2000 : 15_000) });
  const overview = useQuery({ queryKey: ['overview'], queryFn: getOverview, refetchInterval: 60_000 });
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [starting, setStarting] = useState<string | null>(null);
  const running = jobs.data?.running ?? null;

  const run = async (key: string, title: string) => {
    if (CONFIRM[key] && !confirm(`${title}: ${CONFIRM[key]} Continue?`)) return;
    setStarting(key);
    setNote(null);
    try {
      await runJob(key);
      setNote({ ok: true, text: `“${title}” started; its progress shows below.` });
      await queryClient.invalidateQueries({ queryKey: ['jobs'] });
    } catch (e) {
      setNote({ ok: false, text: describeError(e) });
    } finally {
      setStarting(null);
    }
  };
  const list = jobs.data?.jobs ?? [];
  const title = (key: string) => list.find((j) => j.key === key)?.title ?? key;
  return (
    <>
      <PageHead title="System" sub="The jobs that fill the analytics from CoinGecko and Solana. They run every night in order; one job runs at a time.">
        {admin && <button disabled={!!running || !!starting} onClick={() => void run('daily', 'Nightly run')}>Run the whole nightly order</button>}
      </PageHead>
      <Note note={note} onClose={() => setNote(null)} />
      <section className="stats-grid">
        <Stat label="Running now" value={running ? title(running) : 'idle'} />
        <Stat label="Next nightly run" value={jobs.data?.nextDailyAt ? ago(jobs.data.nextDailyAt) : 'off'} hint={jobs.data?.nextDailyAt ? dateTime(jobs.data.nextDailyAt) : 'ANALYTICS_DAILY_AT is off'} />
        <Stat label="Last wallet sync" value={ago(overview.data?.freshness.lastSync)} hint={dateTime(overview.data?.freshness.lastSync)} />
        <Stat label="Metrics computed" value={ago(overview.data?.freshness.metricsAt)} hint={dateTime(overview.data?.freshness.metricsAt)} />
      </section>
      <section className="card">
        <h2 className="flush">Jobs <span className="muted small">in nightly order</span></h2>
        <ErrorLine error={jobs.error} what="Could not load the jobs" />
        {jobs.isLoading && <Loading />}
        {jobs.data && !list.length && <Empty>No jobs registered on this server.</Empty>}
        {list.length > 0 && (
          <div className="table-wrap"><table>
            <thead><tr><th>Job</th><th>Last run</th><th>Result</th>{admin && <th />}</tr></thead>
            <tbody>{list.map((j) => <JobRowView key={j.key} job={j} running={running} admin={admin} starting={starting} onRun={() => void run(j.key, j.title)} />)}</tbody>
          </table></div>
        )}
      </section>
      {list.filter((j) => j.lastRun?.log).map((j) => (
        <details key={j.key} className="card" open={j.key === running || j.lastRun?.status === 'error'}>
          <summary><strong>{j.title}</strong> <span className="muted small">log of the {j.lastRun!.status === 'running' ? 'running' : 'last'} run, {dateTime(j.lastRun!.startedAt)}</span></summary>
          <pre className="term">{j.lastRun!.log}</pre>
        </details>
      ))}
    </>
  );
}

function JobRowView({ job: j, running, admin, starting, onRun }: { job: Job; running: string | null; admin: boolean; starting: string | null; onRun: () => void }) {
  const r = j.lastRun;
  const [cls, label] = r ? (STATE[r.status] ?? ['', r.status]) : ['', 'never run'];
  const stats = r ? Object.entries(r.stats).filter(([, v]) => v !== null && typeof v !== 'object') : [];
  return (
    <tr>
      <td><b>{j.title}</b> <span className="muted small mono">{j.key}</span><div className="muted small">{j.about}</div></td>
      <td className="small">
        {r ? <>{ago(r.startedAt)}<div className="muted">{r.trigger === 'schedule' ? 'nightly' : 'by hand'} · {duration(r.startedAt, r.finishedAt)}</div></> : '—'}
      </td>
      <td>
        <span className={`tag ${cls}`}>{label}</span>
        {stats.length > 0 && <div className="stats-line small">{stats.slice(0, 8).map(([k, v]) => <span key={k}>{k.replace(/_/g, ' ')}: <b>{typeof v === 'number' ? num(v) : String(v)}</b></span>)}</div>}
      </td>
      {admin && <td><button className="small" disabled={!!running || !!starting} onClick={onRun}>{starting === j.key ? 'Starting…' : running === j.key ? 'Running…' : 'Run'}</button></td>}
    </tr>
  );
}
