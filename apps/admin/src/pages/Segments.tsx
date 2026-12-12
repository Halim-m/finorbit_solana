import type { RuleGroup, Segment } from '@finscope/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { deleteSegment, listSegments, saveSegment } from '../api';
import { RuleBuilder } from '../components/RuleBuilder';
import { Empty, ErrorLine, Loading, Note, PageHead } from '../components/ui';
import { describeError } from '../List';
import { ago, dateTime, num } from '../lib/format';
import { campaignFromSegment } from '../lib/campaign';
import { useNav } from '../lib/hooks';
import { cleanRule, ruleComplete } from '../lib/rule';

/** Saved rules: open them in People, turn them into a campaign's audience. */
export function Segments() {
  const { go, admin } = useNav();
  const queryClient = useQueryClient();
  const res = useQuery({ queryKey: ['segments'], queryFn: listSegments });
  const [editing, setEditing] = useState<Segment | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['segments'] });

  const remove = async (s: Segment) => {
    if (!confirm(`Delete the segment “${s.name}”? Campaigns made from it keep their own copy of the rule.`)) return;
    try {
      await deleteSegment(s.id);
      setNote({ ok: true, text: `“${s.name}” deleted.` });
      await refresh();
    } catch (e) {
      setNote({ ok: false, text: `Could not delete: ${describeError(e)}` });
    }
  };
  const campaign = (s: Segment) => {
    const draft = campaignFromSegment(s);
    if (admin) go({ kind: 'edit', id: 0, draft });
    else go({ kind: 'preview', draft, note: `Preview of a campaign for the segment “${s.name}”: its rule is tier 1. Change the tiers to see who each reaches; nothing is saved.` });
  };

  const segments = res.data?.segments ?? [];
  return (
    <>
      <PageHead title="Segments" sub="Saved rules over the analytics. Open one in People to see who is in it, or make it the audience of a campaign: at publish, the app accounts matching it are frozen into the campaign's list.">
        <button className="ghost" onClick={() => go({ kind: 'people' })}>Build a new one in People</button>
      </PageHead>
      <Note note={note} onClose={() => setNote(null)} />
      {editing && admin && <SegmentEditor segment={editing} onCancel={() => setEditing(null)} onSaved={async (name) => { setEditing(null); setNote({ ok: true, text: `“${name}” saved; its size is recounted.` }); await refresh(); }} />}
      <section className="card">
        <ErrorLine error={res.error} what="Could not load the segments" />
        {res.isLoading && <Loading />}
        {res.data && !segments.length && <Empty>No segments yet. Build a rule in People and press “Save as segment”.</Empty>}
        {segments.length > 0 && (
          <div className="table-wrap"><table>
            <thead><tr><th>Name</th><th>Rule</th><th className="num">People</th><th className="num">App accounts</th><th>Updated</th><th /></tr></thead>
            <tbody>{segments.map((s) => (
              <tr key={s.id}>
                <td><b>{s.name}</b></td>
                <td><code className="rule-inline" title={s.text}>{s.text || 'everyone'}</code></td>
                <td className="num">{num(s.peopleCount)}</td>
                <td className="num">{num(s.appUserCount)}</td>
                <td title={dateTime(s.updatedAt)}>{ago(s.updatedAt)}</td>
                <td>
                  <div className="row nowrap">
                    <button className="small" onClick={() => go({ kind: 'people', rule: s.rule })}>Open in People</button>
                    <button className="small ghost" onClick={() => campaign(s)}>{admin ? 'Create campaign' : 'Preview campaign'}</button>
                    {admin && <button className="small ghost" onClick={() => setEditing(s)}>Edit</button>}
                    {admin && <button className="small ghost danger-text" onClick={() => void remove(s)}>Delete</button>}
                  </div>
                </td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </section>
    </>
  );
}

function SegmentEditor({ segment, onCancel, onSaved }: { segment: Segment; onCancel: () => void; onSaved: (name: string) => Promise<void> }) {
  const [name, setName] = useState(segment.name);
  const [rule, setRule] = useState<RuleGroup>(segment.rule);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async () => {
    setBusy(true);
    setError('');
    try {
      await saveSegment(segment.id, { name: name.trim(), rule: cleanRule(rule) });
      await onSaved(name.trim());
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="card editing">
      <h2 className="flush">Edit segment</h2>
      <label>Name<input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></label>
      <RuleBuilder value={rule} onChange={setRule} />
      <div className="row actions">
        <button disabled={busy || name.trim().length < 2 || !ruleComplete(rule)} onClick={() => void save()}>{busy ? 'Saving…' : 'Save'}</button>
        <button className="ghost" onClick={onCancel}>Cancel</button>
      </div>
      {error && <p className="error">{error}</p>}
    </section>
  );
}
