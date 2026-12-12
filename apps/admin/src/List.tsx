import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ApiError, campaignFromCoinGecko, listCampaigns } from './api';

/** A CoinGecko coin id ("bonk") or a Solana mint: a draft with content, key facts and questions computed from its data. */
function FromCoinGecko({ onCreated }: { onCreated: (id: number) => void }) {
  const queryClient = useQueryClient();
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const create = async () => {
    const v = value.trim();
    if (!v) return;
    setBusy(true);
    setError(null);
    try {
      // a mint is base58 and long; a coin id is short, lowercase, with dashes
      const body = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(v) ? { mint: v } : { coinId: v.toLowerCase() };
      const made = await campaignFromCoinGecko(body);
      await queryClient.invalidateQueries({ queryKey: ['campaigns'] });
      onCreated(made.id);
    } catch (e) {
      setError(e instanceof ApiError ? e.code : (e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="card">
      <h2>CoinGecko'dan oluştur</h2>
      <p style={{ color: 'var(--muted)' }}>CoinGecko coin id'si (ör. <code>bonk</code>) ya da Solana mint adresi gir. Tanıtım, temel bilgiler ve 5-8 soru CoinGecko verisinden hesaplanır; taslak açılır, yayından önce gözden geçir.</p>
      <div className="row">
        <input value={value} onChange={(e) => setValue(e.target.value)} placeholder="bonk · DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263" onKeyDown={(e) => e.key === 'Enter' && void create()} />
        <button disabled={busy || !value.trim()} onClick={() => void create()}>{busy ? 'Hazırlanıyor…' : 'Taslak oluştur'}</button>
      </div>
      {error && <p className="error">{error}</p>}
      <p style={{ color: 'var(--muted)', fontSize: 12 }}>Data provided by <a href="https://www.coingecko.com/?utm_source=finorbit&utm_medium=referral" target="_blank" rel="noreferrer">CoinGecko</a></p>
    </div>
  );
}

const LABEL = { draft: 'taslak', published: 'yayında', closed: 'kapalı' } as const;

export function List({ onOpen, onPayout, onSignedOut }: { onOpen: (id: number) => void; onPayout: (id: number, title: string) => void; onSignedOut: () => void }) {
  const query = useQuery({ queryKey: ['campaigns'], queryFn: listCampaigns });
  if (query.error instanceof ApiError && query.error.status === 401) onSignedOut();
  if (query.error instanceof ApiError && query.error.code === 'not_admin') {
    return <p className="error">Bu hesap yönetici listesinde değil (ADMIN_EMAILS).</p>;
  }
  return (
    <>
      <div className="row"><button onClick={() => onOpen(0)}>Yeni kampanya</button></div>
      <FromCoinGecko onCreated={onOpen} />
      {query.isLoading && <p>Yükleniyor…</p>}
      {query.error && <p className="error">Yüklenemedi: {(query.error as Error).message}</p>}
      {query.data?.campaigns.map((c) => (
        <div className="card row" key={c.id} style={{ justifyContent: 'space-between' }}>
          <div>
            <strong>{c.title.tr}</strong> <span className={`pill ${c.status}`}>{LABEL[c.status]}</span>
            {c.isOnboarding && <span className="pill"> tanıtım</span>}
            <div style={{ color: 'var(--muted)' }}>#{c.id}{c.opensAt ? ` · açılış ${new Date(c.opensAt).toLocaleString('tr-TR')}` : ''}</div>
          </div>
          <div className="row">
            {c.status === 'closed' && !c.isOnboarding && <button onClick={() => onPayout(c.id, c.title.tr)}>Ödeme</button>}
            <button className="ghost" onClick={() => onOpen(c.id)}>Aç</button>
          </div>
        </div>
      ))}
    </>
  );
}
