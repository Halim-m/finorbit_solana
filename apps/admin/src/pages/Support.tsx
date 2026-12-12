import type { AdminSupportItem } from '@finscope/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { listSupport, replySupport } from '../api';
import { Addr, Empty, ErrorLine, Loading, PageHead, Seg } from '../components/ui';
import { describeError } from '../List';
import { dateTime, isBase58 } from '../lib/format';

type Status = AdminSupportItem['status'];
const KIND: Record<string, string> = { data_correction: 'Data correction', complaint: 'Complaint', suggestion: 'Suggestion', other: 'Other' };
const STATUS: Record<Status, [string, string]> = { open: ['warn', 'new'], reviewing: ['', 'reviewing'], resolved: ['sync-ok', 'resolved'], rejected: ['bad', 'rejected'] };

/** Requests from the app's people (personal data: admin only). A reply reaches them as an in-app notification. */
export function Support() {
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<Status | 'all'>('open');
  const res = useQuery({ queryKey: ['support', filter], queryFn: () => listSupport(filter === 'all' ? '' : filter), refetchInterval: 30_000 });
  const requests = res.data?.requests ?? [];
  return (
    <>
      <PageHead title="Support" sub="Data corrections, complaints and suggestions sent from the app. Your reply reaches the person as a notification." />
      <div className="row" style={{ marginBottom: 12 }}>
        <Seg value={filter} onChange={setFilter} label="Status" options={[['open', 'New'], ['reviewing', 'Reviewing'], ['resolved', 'Resolved'], ['rejected', 'Rejected'], ['all', 'All']]} />
      </div>
      <ErrorLine error={res.error} what="Could not load the requests" />
      {res.isLoading && <Loading />}
      {res.data && !requests.length && <Empty>No requests here.</Empty>}
      {requests.map((r) => <Request key={`${r.id}-${r.status}-${r.reply ?? ''}`} r={r} onDone={() => queryClient.invalidateQueries({ queryKey: ['support'] })} />)}
    </>
  );
}

function Request({ r, onDone }: { r: AdminSupportItem; onDone: () => Promise<void> }) {
  const [status, setStatus] = useState<Status>(r.status);
  const [reply, setReply] = useState(r.reply ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [cls, label] = STATUS[r.status];
  const changed = status !== r.status || reply.trim() !== (r.reply ?? '');
  const send = async () => {
    setBusy(true);
    setError('');
    try {
      await replySupport(r.id, { status, ...(reply.trim() ? { reply: reply.trim() } : {}) });
      await onDone();
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="card">
      <div className="row between">
        <div>
          <b>{KIND[r.kind] ?? r.kind}{r.token ? ` · ${r.token}` : ''}{r.network ? ` · ${r.network}` : ''}</b>
          <div className="muted small">{r.who ?? `account #${r.userId}`} · {dateTime(r.createdAt)}</div>
        </div>
        <span className={`tag ${cls}`}>{label}</span>
      </div>
      <p className="message">{r.message}</p>
      {r.txHash && <p className="small">Transaction: {isBase58(r.txHash, 64, 90) ? <Addr value={r.txHash} kind="tx" /> : <code>{r.txHash}</code>}</p>}
      <div className="reply-row">
        <select value={status} aria-label="New status" onChange={(e) => setStatus(e.target.value as Status)}>
          <option value="open">New (no change)</option>
          <option value="reviewing">Reviewing</option>
          <option value="resolved">Resolved</option>
          <option value="rejected">Rejected</option>
        </select>
        <textarea placeholder="Reply to the person (shown in the app as a notification)" value={reply} maxLength={2000} onChange={(e) => setReply(e.target.value)} />
        <button disabled={busy || !changed} onClick={() => void send()}>{busy ? 'Sending…' : 'Send'}</button>
      </div>
      {error && <p className="error">{error}</p>}
    </section>
  );
}
