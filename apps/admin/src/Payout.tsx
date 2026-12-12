import type { PayoutView } from '@finscope/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ApiError, checkFunding, getPayout, getWinners, preparePayout } from './api';
import { MESSAGES } from './List';

const STATUS: Record<PayoutView['status'], string> = {
  none: 'not prepared', prepared: 'prepared, waiting for funds', funded: 'funded, claims open', legacy: 'old BSC distribution (closed)',
};
const solscan = (kind: 'account' | 'tx', id: string, cluster: string) =>
  `https://solscan.io/${kind}/${id}${cluster === 'mainnet-beta' ? '' : `?cluster=${cluster}`}`;
const short = (a: string) => (a.length > 12 ? `${a.slice(0, 4)}…${a.slice(-4)}` : a);

function describe(error: unknown): string {
  if (error instanceof ApiError) {
    const d = error.details as { missing?: string; required?: string; balance?: string } | undefined;
    if (error.code === 'treasury_underfunded' && d) return `Not enough USDC in the treasury: ${d.balance} there, ${d.required} needed, ${d.missing} missing.`;
    return MESSAGES[error.code] ?? error.code;
  }
  return error instanceof Error ? error.message : 'error';
}

/**
 * Paying a closed campaign on Solana: 1) prepare freezes who is paid and the total, 2) send that much USDC (the mint
 * shown) to the treasury wallet, 3) the funding check reads the treasury balance on chain and opens the claims.
 * Winners then claim with their own wallets and pay the network fee. The jury sees it all, without the buttons.
 */
export function Payout({ id, title, readOnly, onBack }: { id: number; title: string; readOnly: boolean; onBack: () => void }) {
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
        <h2 style={{ margin: 0 }}>Payout · {title} <span style={{ color: 'var(--muted)' }}>#{id}</span></h2>
        <button className="ghost" onClick={onBack}>← Campaigns</button>
      </div>
      <p style={{ color: 'var(--muted)' }}>
        1) Prepare freezes who is paid and the total. 2) Send that much USDC to the treasury wallet. 3) The funding check reads the treasury
        balance on chain and only then opens the claims. Winners claim with their own wallet (in the app or as a Blink) and pay the network fee;
        the treasury only co-signs each transfer.
      </p>
      {payout.error && <p className="error">Could not load: {describe(payout.error)}</p>}
      {p && (
        <div className="card">
          <p><strong>Status:</strong> {STATUS[p.status]} · {p.cluster}</p>
          <table><tbody>
            <tr><td>Treasury wallet</td><td>{p.treasury ? <a href={solscan('account', p.treasury, p.cluster)} target="_blank" rel="noreferrer"><code>{p.treasury}</code></a> : <span className="error">TREASURY_SECRET_KEY is not set</span>}</td></tr>
            <tr><td>Token (mint)</td><td><a href={solscan('account', p.mint, p.cluster)} target="_blank" rel="noreferrer"><code>{p.mint}</code></a></td></tr>
            <tr><td>This campaign&apos;s total</td><td>{p.total ?? '—'} USDC · {p.winners} winners{p.excluded ? `, ${p.excluded} left out` : ''}</td></tr>
            <tr><td>In the treasury now</td><td>{p.balance ?? 'unreadable'} USDC</td></tr>
            <tr><td>The treasury must hold</td><td>{p.required ?? '—'} USDC <span style={{ color: 'var(--muted)' }}>(funded payouts not yet claimed{p.status === 'prepared' ? ' + this campaign' : ''})</span></td></tr>
            <tr><td>Claimed</td><td>{p.claimed} people</td></tr>
          </tbody></table>
          {!readOnly && p.status === 'prepared' && p.treasury && (
            <p style={{ color: 'var(--muted)' }}>
              To fund it, send at least <strong>{p.required} USDC</strong> of this mint to the treasury wallet (its address is enough: the token
              account is its associated account), then press “Check funding”. If it falls short, nothing changes.
            </p>
          )}
          <div className="row">
            {!readOnly && (p.status === 'none' || p.status === 'prepared') && (
              <button disabled={busy} onClick={() => run('Winners frozen.', () => preparePayout(id))}>
                {p.status === 'none' ? 'Prepare payout' : 'Prepare again'}
              </button>
            )}
            {!readOnly && p.status === 'prepared' && <button disabled={busy} onClick={() => run('Funded: winners can claim.', () => checkFunding(id))}>Check funding</button>}
            <button className="ghost" disabled={busy} onClick={() => { void payout.refetch(); void winners.refetch(); }}>Refresh</button>
          </div>
          {message && <p className={message.kind}>{message.text}</p>}
        </div>
      )}
      <h2>Winners</h2>
      {winners.data && (
        <table>
          <thead><tr><th>#</th><th>Account</th><th>Wallet</th><th>Amount</th><th>Steps</th><th>Status</th></tr></thead>
          <tbody>
            {winners.data.winners.map((w) => (
              <tr key={w.userId}>
                <td>{w.slotNo}</td>
                <td>{w.userId}</td>
                <td><code title={w.address}>{short(w.address)}</code></td>
                <td>{w.amount}</td>
                <td>{w.social}</td>
                <td>
                  {w.status === 'void' ? 'void'
                    : w.claimed ? (w.claimTx && p ? <a href={solscan('tx', w.claimTx, p.cluster)} target="_blank" rel="noreferrer">claimed ↗</a> : 'claimed')
                    : w.inPayout ? 'in payout' : 'left out'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
