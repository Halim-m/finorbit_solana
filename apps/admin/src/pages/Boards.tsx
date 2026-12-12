import type { BoardView } from '@finscope/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { deleteBoard, listBoards, saveBoard } from '../api';
import { Empty, ErrorLine, Loading, Note, PageHead } from '../components/ui';
import { describeError } from '../List';
import { isBase58, isNumericType, makeBoardMetric, parseBoardMetric } from '../lib/format';
import { useCatalog, useNav } from '../lib/hooks';
import { paramOptions } from '../lib/rule';

type Draft = Omit<BoardView, 'id'> & { id: number };
const blank = (position: number): Draft => ({ id: 0, key: '', title: { tr: '', en: '' }, kind: 'metric', metric: null, unit: { tr: '', en: '' }, enabled: true, position });

/** The app's leaderboard tab: what people won, or a number the analytics computes (top 500 app accounts, nightly). */
export function Boards() {
  const { admin, go } = useNav();
  const { metricLabel } = useCatalog();
  const queryClient = useQueryClient();
  const res = useQuery({ queryKey: ['boards'], queryFn: listBoards });
  const [editing, setEditing] = useState<Draft | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['boards'] });
  const boards = [...(res.data?.boards ?? [])].sort((a, b) => a.position - b.position);
  const remove = async (b: BoardView) => {
    if (!confirm(`Remove the board “${b.title.en}” and its scores?`)) return;
    try {
      await deleteBoard(b.id);
      setNote({ ok: true, text: `“${b.title.en}” removed.` });
      await refresh();
    } catch (e) {
      setNote({ ok: false, text: describeError(e) });
    }
  };
  const describeMetric = (b: BoardView) => {
    if (b.kind === 'earned') return 'rewards won';
    const p = parseBoardMetric(b.metric);
    return p.metric ? metricLabel(p.metric, p.param) : '—';
  };
  return (
    <>
      <PageHead title="Leaderboards" sub="The boards in the app's leaderboard tab. A metric board ranks the top 500 app accounts by one analytics number; the nightly leaderboards job fills it.">
        {admin && <button className="ghost" onClick={() => go({ kind: 'system' })}>Fill scores now (System)</button>}
        {admin && <button onClick={() => setEditing(blank((boards.at(-1)?.position ?? 0) + 1))}>New board</button>}
      </PageHead>
      <Note note={note} onClose={() => setNote(null)} />
      {editing && <BoardEditor key={editing.id} board={editing} onCancel={() => setEditing(null)} onSaved={async (t) => { setEditing(null); setNote({ ok: true, text: `“${t}” saved.` }); await refresh(); }} />}
      <section className="card">
        <ErrorLine error={res.error} what="Could not load the boards" />
        {res.isLoading && <Loading />}
        {res.data && !boards.length && <Empty>No leaderboards yet.</Empty>}
        {boards.length > 0 && (
          <div className="table-wrap"><table>
            <thead><tr><th className="num">#</th><th>Board</th><th>Ranked by</th><th>Unit</th><th>In the app</th>{admin && <th />}</tr></thead>
            <tbody>{boards.map((b) => (
              <tr key={b.id}>
                <td className="num">{b.position}</td>
                <td><b>{b.title.en}</b><div className="muted small mono">{b.key}</div></td>
                <td>{b.kind === 'earned' ? <span className="tag">rewards</span> : <span className="tag app">analytics</span>} {describeMetric(b)}</td>
                <td>{b.unit?.en || '—'}</td>
                <td>{b.enabled ? <span className="tag sync-ok">shown</span> : <span className="tag">hidden</span>}</td>
                {admin && (
                  <td><div className="row nowrap">
                    <button className="small ghost" onClick={() => setEditing({ ...b, unit: b.unit ?? { tr: '', en: '' } })}>Edit</button>
                    {b.kind === 'metric' && <button className="small ghost danger-text" onClick={() => void remove(b)}>Remove</button>}
                  </div></td>
                )}
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </section>
    </>
  );
}

function BoardEditor({ board, onCancel, onSaved }: { board: Draft; onCancel: () => void; onSaved: (title: string) => Promise<void> }) {
  const { catalog, byKey, grouped, familyLabel } = useCatalog();
  const [b, setB] = useState<Draft>(board);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { metric, param } = parseBoardMetric(b.metric);
  const picked = byKey[metric];
  const params = picked?.family && catalog ? paramOptions(picked.family, catalog) : null;
  const setMetric = (m: string, p: string | null) => setB({ ...b, metric: m ? makeBoardMetric(m, p) : null });
  const metricOk = b.kind === 'earned' || (!!picked && (!picked.family || (picked.family === 'token' ? isBase58(param ?? '') : !!param)));
  const ok = /^[a-z0-9_-]{2,40}$/.test(b.key) && b.title.tr.trim() && b.title.en.trim() && metricOk;
  const save = async () => {
    setBusy(true);
    setError('');
    try {
      const unit = b.unit && b.unit.tr.trim() && b.unit.en.trim() ? b.unit : null;
      await saveBoard(b.id, { key: b.key, title: b.title, kind: b.kind, metric: b.kind === 'metric' ? b.metric : null, unit, enabled: b.enabled, position: b.position });
      await onSaved(b.title.en);
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="card editing">
      <h2 className="flush">{b.id ? `Edit “${board.title.en}”` : 'New board'}</h2>
      <div className="grid">
        <label>Key (a–z, 0–9, _ -)<input value={b.key} onChange={(e) => setB({ ...b, key: e.target.value.toLowerCase() })} placeholder="meme_buyers" disabled={b.kind === 'earned' && b.id !== 0} /></label>
        <label>Title (EN)<input value={b.title.en} onChange={(e) => setB({ ...b, title: { ...b.title, en: e.target.value } })} /></label>
        <label>Title (TR)<input value={b.title.tr} onChange={(e) => setB({ ...b, title: { ...b.title, tr: e.target.value } })} /></label>
        <label>Kind<select value={b.kind} onChange={(e) => setB({ ...b, kind: e.target.value as Draft['kind'] })}>
          <option value="metric">Analytics metric</option>
          <option value="earned">Rewards won</option>
        </select></label>
        <label>Unit (EN)<input value={b.unit?.en ?? ''} placeholder="$" onChange={(e) => setB({ ...b, unit: { tr: b.unit?.tr ?? '', en: e.target.value } })} /></label>
        <label>Unit (TR)<input value={b.unit?.tr ?? ''} placeholder="$" onChange={(e) => setB({ ...b, unit: { en: b.unit?.en ?? '', tr: e.target.value } })} /></label>
        <label>Position<input type="number" min={0} max={99} value={b.position} onChange={(e) => setB({ ...b, position: Math.min(99, Math.max(0, Number(e.target.value) || 0)) })} /></label>
      </div>
      {b.kind === 'metric' && (
        <div className="grid" style={{ marginTop: 10 }}>
          <label>Ranked by (numbers only)
            <select value={metric} onChange={(e) => setMetric(e.target.value, byKey[e.target.value]?.family ? (paramOptions(byKey[e.target.value]!.family, catalog!)?.[0]?.value ?? null) : null)}>
              <option value="">Pick a metric…</option>
              {grouped.map(([g, ms]) => {
                const numeric = ms.filter((m) => isNumericType(m.type));
                return numeric.length ? <optgroup key={g} label={g}>{numeric.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}</optgroup> : null;
              })}
            </select>
          </label>
          {picked?.family && (params && params.length ? (
            <label>{familyLabel(picked.family)}
              <select value={param ?? ''} onChange={(e) => setMetric(metric, e.target.value)}>{params.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
            </label>
          ) : (
            <label>{picked.family === 'token' ? 'Token mint' : familyLabel(picked.family)}
              <input value={param ?? ''} spellCheck={false} onChange={(e) => setMetric(metric, e.target.value.trim() || null)} />
            </label>
          ))}
          {picked && <p className="muted small">{picked.desc}</p>}
        </div>
      )}
      <label className="check" style={{ marginTop: 10 }}><input type="checkbox" checked={b.enabled} onChange={(e) => setB({ ...b, enabled: e.target.checked })} /> Show in the app</label>
      <div className="row actions">
        <button disabled={busy || !ok} onClick={() => void save()}>{busy ? 'Saving…' : 'Save'}</button>
        <button className="ghost" onClick={onCancel}>Cancel</button>
      </div>
      {error && <p className="error">{error}</p>}
    </section>
  );
}
