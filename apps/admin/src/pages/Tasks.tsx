import type { AdminTask } from '@finscope/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { checkTasks, deleteTask, listCampaigns, listTaskPayouts, listTasks, markTaskPaid, saveTask } from '../api';
import { Addr, Empty, ErrorLine, InlinePrompt, Loading, Note, PageHead } from '../components/ui';
import { describeError } from '../List';
import { dateTime, isBase58, num } from '../lib/format';
import { useNav } from '../lib/hooks';

type Draft = Pick<AdminTask, 'id' | 'title' | 'body' | 'tokenAddress' | 'minAmount' | 'holdDays' | 'bonus' | 'enabled'>;
const blank = (): Draft => ({ id: 0, title: { tr: '', en: '' }, body: { tr: '', en: '' }, tokenAddress: '', minAmount: '', holdDays: 10, bonus: '', enabled: true });

/** Hold-token tasks for a campaign's winners: hold a Solana token for N days, get a bonus. Checked nightly on Solana mainnet. */
export function Tasks() {
  const { admin } = useNav();
  const queryClient = useQueryClient();
  const campaigns = useQuery({ queryKey: ['campaigns'], queryFn: listCampaigns });
  const list = campaigns.data?.campaigns.filter((c) => !c.isOnboarding) ?? [];
  const [cid, setCid] = useState<number | null>(null);
  const current = cid ?? list[0]?.id ?? null;
  const tasks = useQuery({ queryKey: ['tasks', current], queryFn: () => listTasks(current!), enabled: current !== null });
  const payouts = useQuery({ queryKey: ['task-payouts'], queryFn: listTaskPayouts });
  const [editing, setEditing] = useState<Draft | null>(null);
  const [paying, setPaying] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['tasks'] });
    await queryClient.invalidateQueries({ queryKey: ['task-payouts'] });
  };
  const check = async () => {
    setBusy(true);
    setNote(null);
    try {
      const r = await checkTasks();
      setNote({ ok: true, text: `${num(r.checked)} holders checked: ${num(r.completed)} completed, ${num(r.broken)} broke the hold, ${num(r.failed)} could not be read.` });
      await refresh();
    } catch (e) {
      setNote({ ok: false, text: describeError(e) });
    } finally {
      setBusy(false);
    }
  };
  const remove = async (t: AdminTask) => {
    if (!confirm(`Remove the task “${t.title.en}”?`)) return;
    try {
      await deleteTask(t.campaignId, t.id);
      await refresh();
    } catch (e) {
      setNote({ ok: false, text: describeError(e) });
    }
  };
  const paid = async (taskId: number, userId: number, tx: string) => {
    await markTaskPaid(taskId, userId, tx);
    setPaying(null);
    setNote({ ok: true, text: 'Payment recorded.' });
    await refresh();
  };
  return (
    <>
      <PageHead title="Hold-token tasks" sub="Extra rewards for a campaign's winners: hold at least an amount of a Solana token for some days. Balances are read on Solana mainnet every night; the bonus is sent by hand and its transaction recorded here.">
        {admin && <button disabled={busy} onClick={() => void check()}>{busy ? 'Checking…' : 'Check now'}</button>}
      </PageHead>
      <Note note={note} onClose={() => setNote(null)} />
      <section className="card">
        <div className="row between">
          <label className="inline-label">Campaign
            <select value={current ?? ''} onChange={(e) => { setCid(Number(e.target.value)); setEditing(null); }} disabled={!list.length}>
              {list.map((c) => <option key={c.id} value={c.id}>#{c.id} {c.title.en}</option>)}
            </select>
          </label>
          {admin && current !== null && <button className="ghost" onClick={() => setEditing(blank())}>New task</button>}
        </div>
        <ErrorLine error={campaigns.error} what="Could not load the campaigns" />
        <ErrorLine error={tasks.error} what="Could not load the tasks" />
        {campaigns.data && !list.length && <Empty>Tasks belong to a campaign; there is no campaign (other than the intro) yet.</Empty>}
        {editing && current !== null && <TaskEditor key={editing.id} campaignId={current} task={editing} onCancel={() => setEditing(null)} onSaved={async () => { setEditing(null); await refresh(); }} />}
        {tasks.isLoading && current !== null && <Loading />}
        {tasks.data && (tasks.data.tasks.length === 0 ? <Empty>This campaign has no tasks.</Empty> : (
          <div className="table-wrap"><table>
            <thead><tr><th>Task</th><th>Hold</th><th className="num">Bonus</th><th className="num">Holding</th><th className="num">Completed</th><th className="num">Broke</th>{admin && <th />}</tr></thead>
            <tbody>{tasks.data.tasks.map((t) => (
              <tr key={t.id}>
                <td><b>{t.title.en}</b>{!t.enabled && <span className="tag"> hidden</span>}<div className="small"><Addr value={t.tokenAddress} kind="token" /></div></td>
                <td>{t.minAmount} tokens for {t.holdDays} days</td>
                <td className="num">{t.bonus} USDC</td>
                <td className="num">{num(t.holding)}</td><td className="num">{num(t.completed)}</td><td className="num">{num(t.broken)}</td>
                {admin && <td><div className="row nowrap"><button className="small ghost" onClick={() => setEditing(t)}>Edit</button><button className="small ghost danger-text" onClick={() => void remove(t)}>Remove</button></div></td>}
              </tr>
            ))}</tbody>
          </table></div>
        ))}
      </section>

      <section className="card">
        <h2 className="flush">Bonuses to pay</h2>
        <ErrorLine error={payouts.error} what="Could not load the payouts" />
        {payouts.data && (payouts.data.payouts.length === 0 ? <Empty>No completed tasks yet.</Empty> : (
          <div className="table-wrap"><table>
            <thead><tr><th>Task</th><th>Payout wallet</th><th className="num">Bonus</th><th>Completed</th><th>Payment</th></tr></thead>
            <tbody>{payouts.data.payouts.map((p) => {
              const key = `${p.taskId}-${p.userId}`;
              return (
                <tr key={key}>
                  <td>{p.title.en}</td>
                  <td><Addr value={p.address} /></td>
                  <td className="num">{p.bonus} USDC</td>
                  <td className="small">{dateTime(p.completedAt)}</td>
                  <td>{p.paidTx ? <><span className="tag sync-ok">paid</span> <Addr value={p.paidTx} kind="tx" /></>
                    : !admin ? <span className="muted">to pay</span>
                      : paying === key ? (
                        <InlinePrompt label={`Signature of the ${p.bonus} USDC transfer`} placeholder="5h3k…" submit="Record" mono onCancel={() => setPaying(null)} onSubmit={(v) => paid(p.taskId, p.userId, v)}
                          check={(v) => (isBase58(v, 64, 90) ? null : 'A Solana transaction signature (base58, 64–90 characters)')} />
                      ) : <button className="small" onClick={() => setPaying(key)}>Mark paid</button>}
                  </td>
                </tr>
              );
            })}</tbody>
          </table></div>
        ))}
      </section>
    </>
  );
}

function TaskEditor({ campaignId, task, onCancel, onSaved }: { campaignId: number; task: Draft; onCancel: () => void; onSaved: () => Promise<void> }) {
  const [t, setT] = useState<Draft>(task);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const ok = t.title.tr.trim() && t.title.en.trim() && t.body.tr.trim() && t.body.en.trim() && isBase58(t.tokenAddress.trim())
    && /^\d{1,18}(\.\d{1,18})?$/.test(t.minAmount) && /^\d{1,18}(\.\d{1,6})?$/.test(t.bonus) && t.holdDays >= 1 && t.holdDays <= 365;
  const save = async () => {
    setBusy(true);
    setError('');
    try {
      await saveTask(campaignId, t.id, { title: t.title, body: t.body, tokenAddress: t.tokenAddress.trim(), minAmount: t.minAmount, holdDays: t.holdDays, bonus: t.bonus, enabled: t.enabled });
      await onSaved();
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="card editing">
      <h2 className="flush">{t.id ? 'Edit task' : 'New task'}</h2>
      <div className="grid">
        <label>Title (EN)<input value={t.title.en} onChange={(e) => setT({ ...t, title: { ...t.title, en: e.target.value } })} placeholder="Hold BONK for 10 days" /></label>
        <label>Title (TR)<input value={t.title.tr} onChange={(e) => setT({ ...t, title: { ...t.title, tr: e.target.value } })} /></label>
        <label>Token mint (Solana)<input value={t.tokenAddress} spellCheck={false} onChange={(e) => setT({ ...t, tokenAddress: e.target.value })} placeholder="DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263" /></label>
        <label>At least (whole tokens)<input value={t.minAmount} inputMode="decimal" onChange={(e) => setT({ ...t, minAmount: e.target.value.trim() })} placeholder="1000" /></label>
        <label>For how many days<input type="number" min={1} max={365} value={t.holdDays} onChange={(e) => setT({ ...t, holdDays: Number(e.target.value) })} /></label>
        <label>Bonus (USDC)<input value={t.bonus} inputMode="decimal" onChange={(e) => setT({ ...t, bonus: e.target.value.trim() })} placeholder="5" /></label>
      </div>
      <div className="grid" style={{ marginTop: 10 }}>
        <label>Description (EN)<textarea value={t.body.en} onChange={(e) => setT({ ...t, body: { ...t.body, en: e.target.value } })} /></label>
        <label>Description (TR)<textarea value={t.body.tr} onChange={(e) => setT({ ...t, body: { ...t.body, tr: e.target.value } })} /></label>
      </div>
      <label className="check" style={{ marginTop: 10 }}><input type="checkbox" checked={t.enabled} onChange={(e) => setT({ ...t, enabled: e.target.checked })} /> Show to the campaign&apos;s winners</label>
      <div className="row actions">
        <button disabled={busy || !ok} onClick={() => void save()}>{busy ? 'Saving…' : 'Save task'}</button>
        <button className="ghost" onClick={onCancel}>Cancel</button>
      </div>
      {error && <p className="error">{error}</p>}
    </div>
  );
}
