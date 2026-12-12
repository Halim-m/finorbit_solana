import type { AdminCampaign, CampaignInput } from '@finscope/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { ApiError, closeCampaign, getCampaign, publishCampaign, saveCampaign, setEligibility, topHolders } from './api';
import { parseEligibility } from './eligibility';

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
    return problems ? `${error.code}: ${problems.join(', ')}` : error.code;
  }
  return error instanceof Error ? error.message : 'hata';
}

export function Editor({ id, onBack, onSaved }: { id: number; onBack: () => void; onSaved: (id: number) => void }) {
  const queryClient = useQueryClient();
  const loaded = useQuery({ queryKey: ['campaign', id], queryFn: () => getCampaign(id), enabled: id !== 0 });
  const [form, setForm] = useState<CampaignInput>(blank);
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

  const locked = status !== 'draft';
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
    if (!form.tokenAddress) return done('error', 'önce token mint adresini gir');
    try {
      const list = await topHolders(form.tokenAddress);
      setPasted(list.holders.filter((h) => !h.label || !/lp|pool/i.test(h.label)).map((h) => `${h.address},0`).join('\n'));
      done('ok', `${list.holders.length} büyük sahip getirildi (CoinGecko); LP/havuz adresleri çıkarıldı`);
    } catch (e) {
      done('error', describe(e));
    }
  };

  const uploadEligibility = () => {
    const parsed = parseEligibility(pasted, form.tiers);
    if (parsed.problems.length) return done('error', parsed.problems.slice(0, 5).join(' · '));
    void run(`${parsed.entries.length} kayıt yüklendi`, () => setEligibility(id, { entries: parsed.entries }));
  };

  if (id !== 0 && loaded.isLoading) return <p>Yükleniyor…</p>;

  return (
    <>
      <div className="row"><button className="ghost" onClick={onBack}>← Liste</button><span className={`pill ${status}`}>{status}</span></div>
      {locked && <p className="ok">Yayınlanmış kampanya kilitlidir: soru, kademe ve liste değişmez.</p>}

      <fieldset disabled={locked || busy} style={{ border: 0, padding: 0, margin: 0 }}>
        <div className="card">
          <h2>Genel</h2>
          <div className="grid">
            <label>Başlık (TR)<input value={form.title.tr} onChange={(e) => patch({ title: { ...form.title, tr: e.target.value } })} /></label>
            <label>Başlık (EN)<input value={form.title.en} onChange={(e) => patch({ title: { ...form.title, en: e.target.value } })} /></label>
            <label>Özet (TR)<input value={form.blurb?.tr ?? ''} onChange={(e) => patch({ blurb: { tr: e.target.value, en: form.blurb?.en ?? '' } })} /></label>
            <label>Özet (EN)<input value={form.blurb?.en ?? ''} onChange={(e) => patch({ blurb: { tr: form.blurb?.tr ?? '', en: e.target.value } })} /></label>
            <label>Sponsor<input value={form.sponsor ?? ''} onChange={(e) => patch({ sponsor: e.target.value || undefined })} /></label>
            <label>Ceza (sn)<input type="number" min={0} max={600} value={form.penaltySeconds} onChange={(e) => patch({ penaltySeconds: Number(e.target.value) })} /></label>
            <label>Açılış<input type="datetime-local" value={toLocal(form.opensAt)} onChange={(e) => patch({ opensAt: fromLocal(e.target.value) })} /></label>
            <label>Kapanış<input type="datetime-local" value={toLocal(form.closesAt)} onChange={(e) => patch({ closesAt: fromLocal(e.target.value) })} /></label>
            <label>Çekim son tarihi<input type="datetime-local" value={toLocal(form.claimDeadline)} onChange={(e) => patch({ claimDeadline: fromLocal(e.target.value) })} /></label>
            <label>Projenin tokenı (Solana mint)<input value={form.tokenAddress ?? ''} onChange={(e) => patch({ tokenAddress: e.target.value.trim() || undefined })} placeholder="DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263" /></label>
            <label>Katılım kuralı<select value={form.eligibility} disabled={form.isOnboarding} onChange={(e) => patch({ eligibility: e.target.value as CampaignInput['eligibility'] })}>
              <option value="list">Liste: yayında dondurulan cüzdan/hesaplar</option>
              <option value="holding">Elde tutma: katılırken tokenın USD değeri (Solana + CoinGecko)</option>
            </select></label>
            <label>Video bağlantısı<input value={form.videoUrl ?? ''} onChange={(e) => patch({ videoUrl: e.target.value || undefined })} /></label>
            <label>Kapak görseli<input value={form.coverUrl ?? ''} onChange={(e) => patch({ coverUrl: e.target.value || undefined })} /></label>
          </div>
          <p><label className="row" style={{ display: 'flex' }}><input type="checkbox" style={{ width: 'auto' }} checked={form.isOnboarding} onChange={(e) => patch({ isOnboarding: e.target.checked, tiers: e.target.checked ? [] : form.tiers, eligibility: e.target.checked ? 'list' : form.eligibility })} /> Tanıtım kampanyası (hesabı aktifleştirir; kademe ve cüzdan listesi yok)</label></p>
        </div>

        {!form.isOnboarding && (
          <div className="card">
            <h2>{form.eligibility === 'holding' ? 'Kademeler (katılan, değerinin yettiği en yüksek alt sınırlı kademeye girer)' : 'Kademeler (sıralı: cüzdan eşleştiği ilk kademeye düşer)'}</h2>
            <table>
              <thead><tr><th>#</th><th>Ad</th><th>Kişi başı ödül (USDC)</th><th>Kazanan sayısı</th>{form.eligibility === 'holding' && <th>En az tutulan ($)</th>}<th /></tr></thead>
              <tbody>
                {form.tiers.map((t, i) => (
                  <tr key={i}>
                    <td>{i}</td>
                    <td><input value={t.name} onChange={(e) => patch({ tiers: form.tiers.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} /></td>
                    <td><input value={t.rewardPerUser} onChange={(e) => patch({ tiers: form.tiers.map((x, j) => (j === i ? { ...x, rewardPerUser: e.target.value } : x)) })} /></td>
                    <td><input type="number" min={1} value={t.maxWinners} onChange={(e) => patch({ tiers: form.tiers.map((x, j) => (j === i ? { ...x, maxWinners: Number(e.target.value) } : x)) })} /></td>
                    {form.eligibility === 'holding' && <td><input value={t.minHoldingUsd ?? ''} placeholder="10" onChange={(e) => patch({ tiers: form.tiers.map((x, j) => (j === i ? { ...x, minHoldingUsd: e.target.value.trim() || undefined } : x)) })} /></td>}
                    <td><button className="ghost" onClick={() => patch({ tiers: form.tiers.filter((_, j) => j !== i) })}>Sil</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p><button className="ghost" onClick={() => patch({ tiers: [...form.tiers, { name: `Kademe ${form.tiers.length + 1}`, rewardPerUser: '10', maxWinners: 10 }] })}>+ Kademe</button></p>
          </div>
        )}

        <div className="card">
          <h2>Sorular (doğru şıkkı işaretle; yalnız burada görünür)</h2>
          {form.questions.map((q, qi) => (
            <div key={qi} style={{ borderTop: qi ? '1px solid var(--muted)' : 0, paddingTop: qi ? 10 : 0, marginTop: qi ? 10 : 0 }}>
              <div className="grid">
                <label>Soru {qi + 1} (TR)<input value={q.prompt.tr} onChange={(e) => patch({ questions: form.questions.map((x, j) => (j === qi ? { ...x, prompt: { ...x.prompt, tr: e.target.value } } : x)) })} /></label>
                <label>Soru {qi + 1} (EN)<input value={q.prompt.en} onChange={(e) => patch({ questions: form.questions.map((x, j) => (j === qi ? { ...x, prompt: { ...x.prompt, en: e.target.value } } : x)) })} /></label>
              </div>
              {q.options.map((o, oi) => (
                <div className="opt" key={oi}>
                  <input type="radio" style={{ width: 'auto' }} name={`correct-${qi}`} checked={q.correctIndex === oi} onChange={() => patch({ questions: form.questions.map((x, j) => (j === qi ? { ...x, correctIndex: oi } : x)) })} aria-label="doğru şık" />
                  <input placeholder="TR" value={o.tr} onChange={(e) => patch({ questions: form.questions.map((x, j) => (j === qi ? { ...x, options: x.options.map((y, k) => (k === oi ? { ...y, tr: e.target.value } : y)) } : x)) })} />
                  <input placeholder="EN" value={o.en} onChange={(e) => patch({ questions: form.questions.map((x, j) => (j === qi ? { ...x, options: x.options.map((y, k) => (k === oi ? { ...y, en: e.target.value } : y)) } : x)) })} />
                  <button className="ghost" disabled={q.options.length <= 2} onClick={() => patch({ questions: form.questions.map((x, j) => (j === qi ? { ...x, options: x.options.filter((_, k) => k !== oi), correctIndex: Math.min(x.correctIndex, x.options.length - 2) } : x)) })}>×</button>
                </div>
              ))}
              <p className="row">
                <button className="ghost" disabled={q.options.length >= 6} onClick={() => patch({ questions: form.questions.map((x, j) => (j === qi ? { ...x, options: [...x.options, text()] } : x)) })}>+ Şık</button>
                <button className="ghost" onClick={() => patch({ questions: form.questions.filter((_, j) => j !== qi) })}>Soruyu sil</button>
              </p>
            </div>
          ))}
          <p><button className="ghost" onClick={() => patch({ questions: [...form.questions, { prompt: text(), options: [text(), text(), text(), text()], correctIndex: 0 }] })}>+ Soru</button></p>
        </div>

        <div className="row"><button disabled={busy} onClick={() => run('taslak kaydedildi', () => saveCampaign(id, form))}>Taslağı kaydet</button></div>
      </fieldset>

      {id !== 0 && !form.isOnboarding && form.eligibility === 'holding' && (
        <div className="card">
          <h2>Elde tutma kuralı</h2>
          <p style={{ color: 'var(--muted)' }}>Liste yok. Katılan kişinin kanıtlanmış Solana cüzdanlarındaki token bakiyesi (mainnet) CoinGecko'nun zincir üstü fiyatıyla değerlenir; değerin yettiği en yüksek kademeye girer ve o anki değer katılımla birlikte saklanır. Her kademenin alt sınırı olmalı.</p>
        </div>
      )}

      {id !== 0 && !form.isOnboarding && form.eligibility === 'list' && (
        <div className="card">
          <h2>Uygun liste ({eligible}){accounts !== null && <> · dondurulan hesap: {accounts}</>}</h2>
          <p style={{ color: 'var(--muted)' }}>Yayınla dendiği anda her cüzdan, o an onu kanıtlamış hesaba çevrilir; kampanyaya yalnız bu hesaplar katılabilir. Cüzdanı sonra bağlayan ya da başka hesaba taşıyan kimse giremez.</p>
          <p style={{ color: 'var(--muted)' }}>Eski analitik panelinin indirdiği kampanya CSV'sini olduğu gibi yapıştır (kademe adları aynı olmalı), ya da her satıra <code>adres</code> / <code>adres,kademe</code> yaz (kademe numarası yukarıdaki # sütunu; yazılmazsa 0). Yüklemek mevcut listeyi değiştirir.</p>
          <textarea value={pasted} onChange={(e) => setPasted(e.target.value)} disabled={locked} placeholder={'9WzDXwBb…,0\n5Lnceirz…,1'} />
          <p className="row"><button disabled={locked || busy || !pasted.trim()} onClick={uploadEligibility}>Listeyi yükle</button>
            <button className="ghost" disabled={locked || busy || !form.tokenAddress} onClick={() => void loadHolders()}>En büyük sahipleri getir (CoinGecko)</button></p>
        </div>
      )}

      {id !== 0 && (
        <div className="card">
          <h2>Yayın</h2>
          <div className="row">
            <button disabled={busy || status !== 'draft'} onClick={() => confirm('Yayınlanınca soru, kademe ve liste kilitlenir; liste, cüzdanları şu an bağlı olan hesaplara dondurulur. Devam?') && run('yayınlandı', () => publishCampaign(id))}>Yayınla</button>
            <button className="danger" disabled={busy || status !== 'published'} onClick={() => confirm('Kampanya kapatılsın mı?') && run('kapatıldı', () => closeCampaign(id))}>Kapat</button>
          </div>
        </div>
      )}
      {message && <p className={message.kind}>{message.text}</p>}
    </>
  );
}
