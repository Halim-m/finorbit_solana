import type { PayoutView } from '@finscope/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ApiError, checkFunding, getPayout, getWinners, preparePayout } from './api';

const STATUS: Record<PayoutView['status'], string> = {
  none: 'hazırlanmadı', prepared: 'hazır, fon bekliyor', funded: 'fonlandı, talepler açık', legacy: 'eski BSC dağıtımı (kapalı)',
};
const solscan = (kind: 'account' | 'tx', id: string, cluster: string) =>
  `https://solscan.io/${kind}/${id}${cluster === 'mainnet-beta' ? '' : `?cluster=${cluster}`}`;
const short = (a: string) => (a.length > 12 ? `${a.slice(0, 4)}…${a.slice(-4)}` : a);

function describe(error: unknown): string {
  if (error instanceof ApiError) {
    const d = error.details as { missing?: string; required?: string; balance?: string } | undefined;
    if (error.code === 'treasury_underfunded' && d) return `Hazinede yeterli USDC yok: ${d.balance} var, ${d.required} gerekli, ${d.missing} eksik.`;
    return error.code;
  }
  return error instanceof Error ? error.message : 'hata';
}

/**
 * Paying a closed campaign on Solana: 1) prepare freezes who is paid and the total, 2) send that much USDC (the mint
 * shown) to the treasury wallet, 3) the funding check reads the treasury balance on chain and opens the claims.
 * Winners then claim with their own wallets and pay the network fee.
 */
export function Payout({ id, title, onBack }: { id: number; title: string; onBack: () => void }) {
  const queryClient = useQueryClient();
  const payout = useQuery({ queryKey: ['payout', id], queryFn: () => getPayout(id) });
  const winners = useQuery({ queryKey: ['winners', id], queryFn: () => getWinners(id) });
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (what: string, action: () => Promise<PayoutView>) => {
    setBusy(true);
    setMessage(null);
    try {
      queryClient.setQueryData(['payout', id], await action());
      await queryClient.invalidateQueries({ queryKey: ['winners', id] });
      setMessage({ kind: 'ok', text: what });
    } catch (e) {
      setMessage({ kind: 'error', text: describe(e) });
    } finally {
      setBusy(false);
    }
  };

  const p = payout.data;
  return (
    <>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h2 style={{ margin: 0 }}>Ödeme · {title} <span style={{ color: 'var(--muted)' }}>#{id}</span></h2>
        <button className="ghost" onClick={onBack}>Listeye dön</button>
      </div>
      {payout.error && <p className="error">Yüklenemedi: {describe(payout.error)}</p>}
      {p && (
        <div className="card">
          <p><strong>Durum:</strong> {STATUS[p.status]} · {p.cluster}</p>
          <table><tbody>
            <tr><td>Hazine cüzdanı</td><td>{p.treasury ? <a href={solscan('account', p.treasury, p.cluster)} target="_blank" rel="noreferrer"><code>{p.treasury}</code></a> : <span className="error">TREASURY_SECRET_KEY tanımlı değil</span>}</td></tr>
            <tr><td>Token (mint)</td><td><a href={solscan('account', p.mint, p.cluster)} target="_blank" rel="noreferrer"><code>{p.mint}</code></a></td></tr>
            <tr><td>Bu kampanyanın toplamı</td><td>{p.total ?? '—'} USDC · {p.winners} kazanan{p.excluded ? `, ${p.excluded} dışarıda` : ''}</td></tr>
            <tr><td>Hazinede şu an</td><td>{p.balance ?? 'okunamadı'} USDC</td></tr>
            <tr><td>Hazinede olması gereken</td><td>{p.required ?? '—'} USDC <span style={{ color: 'var(--muted)' }}>(fonlanmış ve henüz talep edilmemiş ödemeler{p.status === 'prepared' ? ' + bu kampanya' : ''})</span></td></tr>
            <tr><td>Talep edilen</td><td>{p.claimed} kişi</td></tr>
          </tbody></table>
          {p.status === 'prepared' && p.treasury && (
            <p style={{ color: 'var(--muted)' }}>
              Fonlamak için hazine cüzdanına bu mint'ten en az <strong>{p.required} USDC</strong> gönder (cüzdan adresine göndermek yeterli,
              token hesabı onun ilişkili hesabıdır), sonra “Fonlamayı kontrol et”e bas. Eksikse bir şey değişmez.
            </p>
          )}
          <div className="row">
            {(p.status === 'none' || p.status === 'prepared') && (
              <button disabled={busy} onClick={() => run('Kazananlar donduruldu.', () => preparePayout(id))}>
                {p.status === 'none' ? 'Ödemeyi hazırla' : 'Yeniden hazırla'}
              </button>
            )}
            {p.status === 'prepared' && <button disabled={busy} onClick={() => run('Fonlandı: kazananlar talep edebilir.', () => checkFunding(id))}>Fonlamayı kontrol et</button>}
            <button className="ghost" disabled={busy} onClick={() => { void payout.refetch(); void winners.refetch(); }}>Yenile</button>
          </div>
          {message && <p className={message.kind}>{message.text}</p>}
        </div>
      )}
      <h2>Kazananlar</h2>
      {winners.data && (
        <table>
          <thead><tr><th>#</th><th>Hesap</th><th>Cüzdan</th><th>Tutar</th><th>Adımlar</th><th>Durum</th></tr></thead>
          <tbody>
            {winners.data.winners.map((w) => (
              <tr key={w.userId}>
                <td>{w.slotNo}</td>
                <td>{w.userId}</td>
                <td><code title={w.address}>{short(w.address)}</code></td>
                <td>{w.amount}</td>
                <td>{w.social}</td>
                <td>
                  {w.status === 'void' ? 'iptal'
                    : w.claimed ? (w.claimTx && p ? <a href={solscan('tx', w.claimTx, p.cluster)} target="_blank" rel="noreferrer">talep edildi ↗</a> : 'talep edildi')
                    : w.inPayout ? 'ödemede' : 'dışarıda'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
