import type { AdminCampaign, CampaignInput } from '@finscope/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { ApiError, closeCampaign, getCampaign, publishCampaign, saveCampaign, setEligibility, topHolders } from './api';
import { parseEligibility } from './eligibility';
import { MESSAGES } from './List';

const blank: CampaignInput = {
  title: { tr: '', en: '' }, isOnboarding: false, penaltySeconds: 30, eligibility: 'list', tiers: [], content: [], questions: [],
};
const text = () => ({ tr: '', en: '' });
// datetime-local works in local time without a zone
const toLocal = (iso?: string) => (iso ? new Date(new Date(iso).getTime() - new Date(iso).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '');
const fromLocal = (value: string) => (value ? new Date(value).toISOString() : undefined);

function describe(error: unknown): string {
  if (error instanceof ApiError) {
    const problems = (error.details as { problems?: string[] } | undefined)?.problems;
    return problems ? `${error.code}: ${problems.join(', ')}` : (MESSAGES[error.code] ?? error.code);
  }
  return error instanceof Error ? error.message : 'error';
}

/**
 * One campaign: content, tiers, questions (with the correct option), eligibility and publishing. Read-only for the jury;
 * `preview` shows a draft computed from CoinGecko that was not saved.
 */
export function Editor({ id, preview, readOnly, onBack, onSaved }: { id: number; preview?: CampaignInput; readOnly: boolean; onBack: () => void; onSaved: (id: number) => void }) {
  const queryClient = useQueryClient();
  const loaded = useQuery({ queryKey: ['campaign', id], queryFn: () => getCampaign(id), enabled: id !== 0 });
  const [form, setForm] = useState<CampaignInput>(preview ?? blank);
  const [status, setStatus] = useState<AdminCampaign['status']>('draft');
  const [eligible, setEligible] = useState(0);
  const [accounts, setAccounts] = useState<number | null>(null);
  const [pasted, setPasted] = useState('');
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!loaded.data) return;
    const { id: _id, status: s, publishedAt: _p, eligibleCount, eligibleAccounts, ...input } = loaded.data;
    setForm(input);
    setStatus(s);
    setEligible(eligibleCount);
    setAccounts(eligibleAccounts);
  }, [loaded.data]);
  useEffect(() => {
    if (preview) setForm(preview);
  }, [preview]);

  const locked = readOnly || status !== 'draft';
  const patch = (p: Partial<CampaignInput>) => setForm((f) => ({ ...f, ...p }));
  const done = (kind: 'ok' | 'error', t: string) => setMessage({ kind, text: t });
  const run = async (what: string, action: () => Promise<AdminCampaign | void>) => {
    setBusy(true);
    setMessage(null);
    try {
      const result = await action();
      await queryClient.invalidateQueries({ queryKey: ['campaigns'] });
      if (result) {
        queryClient.setQueryData(['campaign', result.id], result);
        setStatus(result.status);
        setEligible(result.eligibleCount);
        setAccounts(result.eligibleAccounts);
        if (result.id !== id) onSaved(result.id);
      }
      done('ok', what);
    } catch (e) {
      done('error', describe(e));
    } finally {
      setBusy(false);
    }
  };

  // the biggest holders of the campaign token (CoinGecko), pasted as a list for the first tier
  const loadHolders = async () => {
    if (!form.tokenAddress) return done('error', 'enter the token mint first');
    try {
      const list = await topHolders(form.tokenAddress);
      setPasted(list.holders.filter((h) => !h.label || !/lp|pool/i.test(h.label)).map((h) => `${h.address},0`).join('\n'));
      done('ok', `${list.holders.length} biggest holders fetched from CoinGecko; LP and pool addresses left out`);
    } catch (e) {
      done('error', describe(e));
    }
  };

  const uploadEligibility = () => {
    const parsed = parseEligibility(pasted, form.tiers);
    if (parsed.problems.length) return done('error', parsed.problems.slice(0, 5).join(' · '));
    void run(`${parsed.entries.length} entries uploaded`, () => setEligibility(id, { entries: parsed.entries }));
  };

  if (id !== 0 && loaded.isLoading) return <p>Loading…</p>;
  if (loaded.error) return <p className="error">Could not load: {describe(loaded.error)}</p>;

  return (
    <>
      <div className="row"><button className="ghost" onClick={onBack}>← Campaigns</button>{!preview && <span className={`pill ${status}`}>{status}</span>}</div>
      {preview && <p className="ok">Preview of the campaign Finorbit drafts from CoinGecko data. Nothing was saved.</p>}
      {!preview && !readOnly && status !== 'draft' && <p className="ok">A published campaign is locked: questions, tiers and the list no longer change.</p>}

      <fieldset disabled={locked || busy} style={{ border: 0, padding: 0, margin: 0 }}>
        <div className="card">
          <h2>General</h2>
          <div className="grid">
            <label>Title (TR)<input value={form.title.tr} onChange={(e) => patch({ title: { ...form.title, tr: e.target.value } })} /></label>
            <label>Title (EN)<input value={form.title.en} onChange={(e) => patch({ title: { ...form.title, en: e.target.value } })} /></label>
            <label>Summary (TR)<input value={form.blurb?.tr ?? ''} onChange={(e) => patch({ blurb: { tr: e.target.value, en: form.blurb?.en ?? '' } })} /></label>
            <label>Summary (EN)<input value={form.blurb?.en ?? ''} onChange={(e) => patch({ blurb: { tr: form.blurb?.tr ?? '', en: e.target.value } })} /></label>
            <label>Sponsor<input value={form.sponsor ?? ''} onChange={(e) => patch({ sponsor: e.target.value || undefined })} /></label>
            <label>Wrong-answer penalty (s)<input type="number" min={0} max={600} value={form.penaltySeconds} onChange={(e) => patch({ penaltySeconds: Number(e.target.value) })} /></label>
            <label>Opens<input type="datetime-local" value={toLocal(form.opensAt)} onChange={(e) => patch({ opensAt: fromLocal(e.target.value) })} /></label>
            <label>Closes<input type="datetime-local" value={toLocal(form.closesAt)} onChange={(e) => patch({ closesAt: fromLocal(e.target.value) })} /></label>
            <label>Claim deadline<input type="datetime-local" value={toLocal(form.claimDeadline)} onChange={(e) => patch({ claimDeadline: fromLocal(e.target.value) })} /></label>
            <label>Project token (Solana mint)<input value={form.tokenAddress ?? ''} onChange={(e) => patch({ tokenAddress: e.target.value.trim() || undefined })} placeholder="DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263" /></label>
            <label>Who may join<select value={form.eligibility} disabled={form.isOnboarding} onChange={(e) => patch({ eligibility: e.target.value as CampaignInput['eligibility'] })}>
              <option value="list">List: wallets/accounts frozen at publishing</option>
              <option value="holding">Holding: USD value of the token held when joining (Solana + CoinGecko)</option>
            </select></label>
            <label>Video link<input value={form.videoUrl ?? ''} onChange={(e) => patch({ videoUrl: e.target.value || undefined })} /></label>
            <label>Cover image<input value={form.coverUrl ?? ''} onChange={(e) => patch({ coverUrl: e.target.value || undefined })} /></label>
          </div>
          <p><label className="row" style={{ display: 'flex' }}><input type="checkbox" style={{ width: 'auto' }} checked={form.isOnboarding} onChange={(e) => patch({ isOnboarding: e.target.checked, tiers: e.target.checked ? [] : form.tiers, eligibility: e.target.checked ? 'list' : form.eligibility })} /> Intro campaign (activates the account; no tiers or wallet list)</label></p>
        </div>

        {form.content.length > 0 && (
          <div className="card">
            <h2>Brief (what people read before the quiz)</h2>
            {form.content.map((section, i) => (
              <details key={i} open={i === 0}>
                <summary><strong>{section.title.en}</strong></summary>
                <p style={{ whiteSpace: 'pre-wrap' }}>{section.body.en}</p>
              </details>
            ))}
          </div>
        )}

        {!form.isOnboarding && (
          <div className="card">
            <h2>{form.eligibility === 'holding' ? 'Tiers (a participant enters the highest tier their holding reaches)' : 'Tiers (in order: a wallet falls into the first tier it matches)'}</h2>
            <table>
              <thead><tr><th>#</th><th>Name</th><th>Reward per person (USDC)</th><th>Winners</th>{form.eligibility === 'holding' && <th>Min. held ($)</th>}<th /></tr></thead>
              <tbody>
                {form.tiers.map((t, i) => (
                  <tr key={i}>
                    <td>{i}</td>
                    <td><input value={t.name} onChange={(e) => patch({ tiers: form.tiers.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} /></td>
                    <td><input value={t.rewardPerUser} onChange={(e) => patch({ tiers: form.tiers.map((x, j) => (j === i ? { ...x, rewardPerUser: e.target.value } : x)) })} /></td>
                    <td><input type="number" min={1} value={t.maxWinners} onChange={(e) => patch({ tiers: form.tiers.map((x, j) => (j === i ? { ...x, maxWinners: Number(e.target.value) } : x)) })} /></td>
                    {form.eligibility === 'holding' && <td><input value={t.minHoldingUsd ?? ''} placeholder="10" onChange={(e) => patch({ tiers: form.tiers.map((x, j) => (j === i ? { ...x, minHoldingUsd: e.target.value.trim() || undefined } : x)) })} /></td>}
                    <td>{!locked && <button className="ghost" onClick={() => patch({ tiers: form.tiers.filter((_, j) => j !== i) })}>Remove</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!locked && <p><button className="ghost" onClick={() => patch({ tiers: [...form.tiers, { name: `Tier ${form.tiers.length + 1}`, rewardPerUser: '10', maxWinners: 10 }] })}>+ Tier</button></p>}
          </div>
        )}

        <div className="card">
          <h2>Questions (the correct option is marked; it is only ever visible here, never sent to players)</h2>
          {form.questions.map((q, qi) => (
            <div key={qi} style={{ borderTop: qi ? '1px solid var(--muted)' : 0, paddingTop: qi ? 10 : 0, marginTop: qi ? 10 : 0 }}>
              <div className="grid">
                <label>Question {qi + 1} (TR)<input value={q.prompt.tr} onChange={(e) => patch({ questions: form.questions.map((x, j) => (j === qi ? { ...x, prompt: { ...x.prompt, tr: e.target.value } } : x)) })} /></label>
                <label>Question {qi + 1} (EN)<input value={q.prompt.en} onChange={(e) => patch({ questions: form.questions.map((x, j) => (j === qi ? { ...x, prompt: { ...x.prompt, en: e.target.value } } : x)) })} /></label>
              </div>
              {q.options.map((o, oi) => (
                <div className="opt" key={oi}>
                  <input type="radio" style={{ width: 'auto' }} name={`correct-${qi}`} checked={q.correctIndex === oi} onChange={() => patch({ questions: form.questions.map((x, j) => (j === qi ? { ...x, correctIndex: oi } : x)) })} aria-label="correct option" />
                  <input placeholder="TR" value={o.tr} onChange={(e) => patch({ questions: form.questions.map((x, j) => (j === qi ? { ...x, options: x.options.map((y, k) => (k === oi ? { ...y, tr: e.target.value } : y)) } : x)) })} />
                  <input placeholder="EN" value={o.en} onChange={(e) => patch({ questions: form.questions.map((x, j) => (j === qi ? { ...x, options: x.options.map((y, k) => (k === oi ? { ...y, en: e.target.value } : y)) } : x)) })} />
                  {!locked ? <button className="ghost" disabled={q.options.length <= 2} onClick={() => patch({ questions: form.questions.map((x, j) => (j === qi ? { ...x, options: x.options.filter((_, k) => k !== oi), correctIndex: Math.min(x.correctIndex, x.options.length - 2) } : x)) })}>×</button> : <span>{q.correctIndex === oi ? '✓' : ''}</span>}
                </div>
              ))}
              {!locked && (
                <p className="row">
                  <button className="ghost" disabled={q.options.length >= 6} onClick={() => patch({ questions: form.questions.map((x, j) => (j === qi ? { ...x, options: [...x.options, text()] } : x)) })}>+ Option</button>
                  <button className="ghost" onClick={() => patch({ questions: form.questions.filter((_, j) => j !== qi) })}>Remove question</button>
                </p>
              )}
            </div>
          ))}
          {!locked && <p><button className="ghost" onClick={() => patch({ questions: [...form.questions, { prompt: text(), options: [text(), text(), text(), text()], correctIndex: 0 }] })}>+ Question</button></p>}
        </div>

        {!locked && <div className="row"><button disabled={busy} onClick={() => run('draft saved', () => saveCampaign(id, form))}>Save draft</button></div>}
      </fieldset>

      {(id !== 0 || preview) && !form.isOnboarding && form.eligibility === 'holding' && (
        <div className="card">
          <h2>Holding rule</h2>
          <p style={{ color: 'var(--muted)' }}>No list. When someone joins, the token balance of their proven Solana wallets (mainnet) is valued at CoinGecko&apos;s onchain price; they enter the highest tier their value reaches, and that value is stored with the entry as an audit snapshot. Every tier needs a minimum.</p>
        </div>
      )}

      {id !== 0 && !form.isOnboarding && form.eligibility === 'list' && (
        <div className="card">
          <h2>Eligible list ({eligible}){accounts !== null && <> · frozen accounts: {accounts}</>}</h2>
          <p style={{ color: 'var(--muted)' }}>At publishing, each wallet is turned into the account that has proven it at that moment; only those accounts can join. No one who links the wallet later, or moves it to another account, gets in.</p>
          {!readOnly && <p style={{ color: 'var(--muted)' }}>Paste one <code>address</code> or <code>address,tier</code> per line (tier is the # column above, 0 when left out), or the campaign CSV exported by the analytics panel. Uploading replaces the current list.</p>}
          {!readOnly && <textarea value={pasted} onChange={(e) => setPasted(e.target.value)} disabled={locked} placeholder={'9WzDXwBb…,0\n5Lnceirz…,1'} />}
          {!readOnly && (
            <p className="row"><button disabled={locked || busy || !pasted.trim()} onClick={uploadEligibility}>Upload list</button>
              <button className="ghost" disabled={locked || busy || !form.tokenAddress} onClick={() => void loadHolders()}>Fetch biggest holders (CoinGecko)</button></p>
          )}
        </div>
      )}

      {id !== 0 && !readOnly && (
        <div className="card">
          <h2>Publishing</h2>
          <div className="row">
            <button disabled={busy || status !== 'draft'} onClick={() => confirm('Publishing locks questions, tiers and the list, and freezes the list to the accounts that hold those wallets now. Continue?') && run('published', () => publishCampaign(id))}>Publish</button>
            <button className="danger" disabled={busy || status !== 'published'} onClick={() => confirm('Close this campaign?') && run('closed', () => closeCampaign(id))}>Close</button>
          </div>
        </div>
      )}
      {message && <p className={message.kind}>{message.text}</p>}
    </>
  );
}
