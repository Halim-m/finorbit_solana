import { useQuery } from '@tanstack/react-query';
import { ApiError, listCampaigns } from './api';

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
