import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { getPlatformStats, listAppUsers, setUserStatus, type AppUser } from '../api';
import { AreaChart, ChartCard, dayPoint, HBars } from '../components/charts';
import { Empty, ErrorLine, Note, PageHead, Pager, Stat } from '../components/ui';
import { describeError } from '../List';
import { day, num } from '../lib/format';
import { useDebounced } from '../lib/hooks';

// the API names the funnel's steps in Turkish; the console speaks English
const FUNNEL = ['Signed up', 'Verified a wallet', 'Solved the intro (active)', 'Joined a campaign', 'Won'];

/** The app's accounts (personal data: admin only, never the jury): totals, the funnel, signups, ban and unban. */
export function AppUsers() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const q = useDebounced(search.trim(), 300);
  const stats = useQuery({ queryKey: ['platform-stats'], queryFn: getPlatformStats, refetchInterval: 60_000 });
  const users = useQuery({ queryKey: ['app-users', q, page], queryFn: () => listAppUsers(q, page), placeholderData: keepPreviousData });
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const toggle = async (u: AppUser) => {
    const banning = u.status !== 'banned';
    if (!confirm(banning ? `Ban ${u.email ?? `#${u.id}`}? They can no longer sign in or play.` : `Lift the ban on ${u.email ?? `#${u.id}`}?`)) return;
    try {
      await setUserStatus(u.id, banning ? 'banned' : 'active');
      setNote({ ok: true, text: banning ? `#${u.id} banned.` : `#${u.id} can sign in again.` });
      await queryClient.invalidateQueries({ queryKey: ['app-users'] });
    } catch (e) {
      setNote({ ok: false, text: describeError(e) });
    }
  };
  const s = stats.data;
  const size = users.data?.size ?? 50;
  const pages = users.data ? Math.max(1, Math.ceil(users.data.total / size)) : 1;
  return (
    <>
      <PageHead title="App users" sub="Accounts registered in the Finorbit app. Personal data: only full admins see this page." />
      <ErrorLine error={stats.error} what="Could not load the app's numbers" />
      {s && (
        <>
          <section className="stats-grid">
            <Stat label="Registered" value={num(s.totals.users)} />
            <Stat label="New, last 7 days" value={num(s.totals.new_7d)} />
            <Stat label="Verified a wallet" value={num(s.totals.with_wallet)} sub={`${num(s.totals.wallets)} wallets`} />
            <Stat label="Active (intro solved)" value={num(s.totals.onboarded)} />
            <Stat label="Participations" value={num(s.totals.participations)} sub={`${num(s.totals.finished)} finished`} />
            <Stat label="Wins" value={num(s.totals.wins)} />
            <Stat label="Rewards won" value={`${s.totalOwed} USDC`} />
          </section>
          <div className="two">
            <ChartCard title="Funnel" hint="from signing up to winning">
              <HBars rows={s.funnel.map((f, i) => ({ name: FUNNEL[i] ?? f.step, value: f.count }))} />
            </ChartCard>
            <ChartCard title="Signups" hint="last 30 days">
              <AreaChart data={s.signups.map((x) => dayPoint(x.day, x.count))} format={(v) => `${num(v)} signups`} />
            </ChartCard>
          </div>
        </>
      )}
      <section className="card">
        <div className="row between">
          <h2 className="flush">Accounts</h2>
          <input type="search" className="search" placeholder="Search by email" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} aria-label="Search accounts" />
        </div>
        <Note note={note} onClose={() => setNote(null)} />
        <ErrorLine error={users.error} what="Could not load the accounts" />
        <div className="table-wrap"><table>
          <thead><tr><th className="num">#</th><th>Email</th><th>Sign-in</th><th>Status</th><th>Joined</th><th className="num">Wallets</th><th className="num">Played</th><th className="num">Won</th><th /></tr></thead>
          <tbody className={users.isFetching ? 'stale' : ''}>{users.data?.users.map((u) => (
            <tr key={u.id}>
              <td className="num mono">{u.id}</td>
              <td>{u.email ?? <span className="muted">—</span>}</td>
              <td className="small">{u.providers ?? '—'}</td>
              <td>{u.status === 'banned' ? <span className="tag bad">banned</span> : u.onboarded_at ? <span className="tag sync-ok">active</span> : <span className="tag">in intro</span>}</td>
              <td>{day(u.created_at)}</td>
              <td className="num">{num(u.wallets)}</td><td className="num">{num(u.participations)}</td><td className="num">{num(u.wins)}</td>
              <td><button className={`small ghost${u.status === 'banned' ? '' : ' danger-text'}`} onClick={() => void toggle(u)}>{u.status === 'banned' ? 'Unban' : 'Ban'}</button></td>
            </tr>
          ))}</tbody>
        </table></div>
        {users.data && !users.data.users.length && <Empty>No accounts{q ? ' match this search' : ''}.</Empty>}
        <Pager page={page} pages={pages} onPage={setPage} busy={users.isFetching} total={users.data?.total} noun="accounts" />
      </section>
    </>
  );
}
