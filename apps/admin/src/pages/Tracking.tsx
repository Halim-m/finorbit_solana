import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { disqualify, getTracking, listCampaigns, type CampaignTracking } from '../api';
import { AreaChart, ChartCard, HBars } from '../components/charts';
import { Addr, Empty, ErrorLine, InlinePrompt, Loading, Meter, Note, PageHead, Stat } from '../components/ui';
import { dateTime, num } from '../lib/format';
import { useNav } from '../lib/hooks';

const OUTCOME: Record<string, string> = { won: 'won', full: 'tier full', done: 'finished', disqualified: 'disqualified' };
const STATUS: Record<string, string> = { draft: 'draft', published: 'live', closed: 'closed' };
const titleOf = (t: CampaignTracking['campaign']['title']) => (typeof t === 'string' ? t : (t.en ?? t.tr ?? ''));

/** A campaign as it runs: slots left per tier, the funnel, wrong answers, finishing times and the participants. */
export function Tracking({ id }: { id?: number }) {
  const { go } = useNav();
  const campaigns = useQuery({ queryKey: ['campaigns'], queryFn: listCampaigns, refetchInterval: 30_000 });
  const list = campaigns.data?.campaigns ?? [];
  const current = id ?? list.find((c) => c.status === 'published' && !c.isOnboarding)?.id ?? list.find((c) => !c.isOnboarding)?.id ?? list[0]?.id;
  return (
    <>
      <PageHead title="Live tracking" sub="A campaign as it runs: slots left per tier, how far people got, wrong answers and finishing times. Refreshes every 5 seconds.">
        <label className="inline-label">Campaign
          <select value={current ?? ''} onChange={(e) => go({ kind: 'tracking', id: Number(e.target.value) })} disabled={!list.length}>
            {list.map((c) => <option key={c.id} value={c.id}>#{c.id} {c.title.en} ({STATUS[c.status]})</option>)}
          </select>
        </label>
      </PageHead>
      <ErrorLine error={campaigns.error} what="Could not load the campaigns" />
      {campaigns.data && !list.length && <Empty>No campaigns yet.</Empty>}
      {current !== undefined && <Live id={current} />}
    </>
  );
}

function Live({ id }: { id: number }) {
  const { admin, jury, go } = useNav();
  const queryClient = useQueryClient();
  const res = useQuery({ queryKey: ['tracking', id], queryFn: () => getTracking(id), refetchInterval: 5000 });
  const [dq, setDq] = useState<number | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const t = res.data;
  if (res.error && !t) return <ErrorLine error={res.error} what="Could not load the tracking" />;
  if (!t) return <Loading />;
  const f = t.funnel;
  const total = t.tiers.reduce((a, x) => a + x.maxWinners, 0);
  const left = t.tiers.reduce((a, x) => a + Math.max(0, x.maxWinners - x.filled), 0);
  const remove = async (userId: number, reason: string) => {
    await disqualify(id, userId, reason);
    setDq(null);
    setNote({ ok: true, text: `Account #${userId} disqualified; the next finisher in the tier takes the place.` });
    await queryClient.invalidateQueries({ queryKey: ['tracking', id] });
  };
  return (
    <>
      <div className="card row between">
        <div>
          <strong>{titleOf(t.campaign.title) || `Campaign #${t.campaign.id}`}</strong> <span className={`pill ${t.campaign.status}`}>{STATUS[t.campaign.status] ?? t.campaign.status}</span>
          {t.campaign.isOnboarding && <span className="pill">intro</span>}
          <div className="muted small">{dateTime(t.campaign.opensAt)} → {dateTime(t.campaign.closesAt)}</div>
        </div>
        <div className="row">
          <button className="ghost small" onClick={() => go({ kind: 'edit', id })}>Open campaign</button>
          {t.campaign.status === 'closed' && !t.campaign.isOnboarding && <button className="small" onClick={() => go({ kind: 'payout', id, title: titleOf(t.campaign.title) })}>Payout</button>}
        </div>
      </div>
      <Note note={note} onClose={() => setNote(null)} />
      <section className="stats-grid">
        <Stat label="Slots left" value={`${num(left)} / ${num(total)}`} />
        <Stat label="Eligible" value={num(t.eligibleWallets)} hint="Entries on the eligibility list (accounts and wallets)" />
        <Stat label="Joined" value={num(f.joined)} />
        <Stat label="Started" value={num(f.started)} hint="Answered at least one question" />
        <Stat label="Finished" value={num(f.finished)} />
        <Stat label="Won" value={num(f.won)} />
        <Stat label="Tier full" value={num(f.missed)} hint="Finished after their tier's slots were taken" />
        <Stat label="Disqualified" value={num(f.disqualified)} />
        <Stat label="Flagged" value={num(f.flagged)} hint="Answers faster than a person reads (fast_answer)" />
        <Stat label="Wrong answers" value={num(f.wrong_answers)} />
      </section>
      <div className="two">
        <section className="card">
          <h2 className="flush">Tiers</h2>
          {t.tiers.length === 0 && <Empty>No tiers (an intro campaign).</Empty>}
          {t.tiers.map((x) => (
            <div key={x.name} className="tier-line">
              <div className="row between"><b>{x.name}</b><span className="small">{num(x.filled)} / {num(x.maxWinners)} filled · {num(x.eligible)} eligible</span></div>
              <Meter value={x.maxWinners ? x.filled / x.maxWinners : 0} label={`${x.name} filled`} />
            </div>
          ))}
        </section>
        <ChartCard title="Wrong answers" hint="people who finished, by wrong answers">
          <HBars rows={t.wrongAnswers.map((w) => ({ name: `${w.wrong}${w.wrong >= 5 ? '+' : ''} wrong`, value: w.count }))} empty="Nobody finished yet." />
        </ChartCard>
      </div>
      <ChartCard title="Finishing times" hint="minutes after opening">
        <AreaChart data={t.finishTimeline.map((x) => ({ x: x.minute, y: x.count, label: `min ${x.minute}` }))} format={(v) => `${num(v)} finished`} empty="Finishing times appear once people finish." />
      </ChartCard>
      <section className="card">
        <h2 className="flush">Participants <span className="muted small">{num(t.participants.length)}{t.participants.length >= 300 ? ' (first 300)' : ''}</span></h2>
        {t.participants.length === 0 ? <Empty>Nobody joined yet.</Empty> : (
          <div className="table-wrap"><table>
            <thead><tr><th>Account</th><th>Wallet</th><th>Tier</th><th>Outcome</th><th className="num">Slot</th><th className="num">Wrong</th><th>Finished</th><th>Flags</th>{admin && <th />}</tr></thead>
            <tbody>{t.participants.map((p) => (
              <tr key={p.userId}>
                <td>{!jury && p.email ? p.email : `#${p.userId}`}</td>
                <td><Addr value={p.address} /></td>
                <td>{p.tier ?? '—'}</td>
                <td>{p.outcome ? <span className={`tag outcome-${p.outcome}`}>{OUTCOME[p.outcome] ?? p.outcome}</span> : <span className="muted">playing</span>}</td>
                <td className="num">{p.slotNo ?? '—'}</td>
                <td className="num">{p.wrong}</td>
                <td className="small">{dateTime(p.completedAt)}</td>
                <td>{(p.flags ?? []).map((x) => <span key={x} className="tag warn">{x === 'fast_answer' ? 'fast answers' : x}</span>)}</td>
                {admin && (
                  <td>{p.outcome === 'won' && (dq === p.userId ? (
                    <InlinePrompt label="Reason" placeholder="e.g. second account of the same person" submit="Disqualify" onCancel={() => setDq(null)} onSubmit={(v) => remove(p.userId, v)}
                      check={(v) => (v.length < 3 ? 'At least 3 characters' : v.length > 200 ? 'At most 200 characters' : null)} />
                  ) : <button className="ghost small danger-text" onClick={() => setDq(p.userId)}>Disqualify</button>)}</td>
                )}
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </section>
    </>
  );
}
