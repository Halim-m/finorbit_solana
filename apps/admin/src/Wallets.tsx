import type { WalletAnalysis, WalletSegment } from '@finscope/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { activeWallets, analyzeWallet } from './api';
import { CG_URL, describeError } from './List';

const usd = (v: number | null | undefined) => {
  if (v == null || !Number.isFinite(v)) return '—';
  const a = Math.abs(v);
  const sign = v < 0 ? '−' : '';
  if (a >= 1e9) return `${sign}$${(a / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `${sign}$${(a / 1e6).toFixed(2)}M`;
  if (a >= 1e4) return `${sign}$${(a / 1e3).toFixed(1)}K`;
  if (a >= 1) return `${sign}$${a.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
  return a === 0 ? '$0' : `${sign}$${a.toPrecision(3)}`;
};
const amount = (s: string) => Number(s).toLocaleString('en-US', { maximumFractionDigits: 4 });
const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
const ago = (iso: string) => {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
  return m < 60 ? `${m} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
};
const pnlColor = (v: number | null) => (v == null || v === 0 ? undefined : v > 0 ? 'var(--green)' : 'var(--red)');

const SEGMENTS: Record<WalletSegment, string> = {
  whale: 'Whale: $100K+ in the wallet',
  mid_size: 'Mid-size: $1K–$100K',
  small: 'Small: under $1K',
  bot_like: 'Bot-like: 100+ trades in the last day',
  active_trader: 'Active trader: 10+ trades in 7 days',
  occasional: 'Occasional: traded in the last 30 days',
  dormant: 'Dormant: no trade in 30 days',
  stable_heavy: 'Mostly stablecoins',
  long_tail: 'Mostly long-tail tokens (pools under $1M)',
  concentrated: 'One holding is 80%+ of the value',
  in_profit: 'Net PnL positive',
  in_loss: 'Net PnL negative',
};

function Report({ w }: { w: WalletAnalysis }) {
  return (
    <>
      <div className="card">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <a href={`https://solscan.io/account/${w.address}`} target="_blank" rel="noreferrer"><code>{w.address}</code></a>
          <strong style={{ fontSize: 22 }}>{usd(w.totalValueUsd)}</strong>
        </div>
        <p style={{ color: 'var(--muted)', margin: '4px 0 10px' }}>{w.holdingsCount.toLocaleString('en-US')} tokens held on Solana</p>
        <div className="row">{w.segments.map((s) => <span key={s} className="pill" title={SEGMENTS[s]}>{SEGMENTS[s]}</span>)}</div>
      </div>

      <div className="card">
        <h2 style={{ marginTop: 0 }}>Live campaigns this wallet could join</h2>
        {w.campaigns.length === 0 ? <p style={{ color: 'var(--muted)' }}>No live holding campaign right now.</p> : (
          <table>
            <thead><tr><th>Campaign</th><th>Held of its token</th><th>Tier now</th><th>Reward</th></tr></thead>
            <tbody>{w.campaigns.map((c) => (
              <tr key={c.id}><td>{c.title.en}</td><td>{usd(Number(c.valueUsd))}</td><td>{c.tier ?? <span style={{ color: 'var(--muted)' }}>not eligible</span>}</td><td>{c.rewardPerUser ? `${Number(c.rewardPerUser)} USDC` : '—'}</td></tr>
            ))}</tbody>
          </table>
        )}
        <p style={{ color: 'var(--muted)', fontSize: 12 }}>An estimate from CoinGecko&apos;s balances. When someone joins, the API re-reads their wallets on Solana mainnet and prices the holding with CoinGecko.</p>
      </div>

      <div className="grid">
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Trading</h2>
          <table><tbody>
            <tr><td>Last trade</td><td>{w.activity.lastTradeAt ? ago(w.activity.lastTradeAt) : 'none found'}</td></tr>
            <tr><td>Trades, last 24 h</td><td>{w.activity.trades24h}{w.activity.sampled >= 100 && w.activity.trades24h >= 100 ? '+' : ''}</td></tr>
            <tr><td>Trades, last 7 days</td><td>{w.activity.trades7d}{w.activity.sampled >= 100 ? '+' : ''}</td></tr>
            <tr><td>Buys / sells</td><td>{w.activity.buys} / {w.activity.sells} <span style={{ color: 'var(--muted)' }}>(latest {w.activity.sampled})</span></td></tr>
            <tr><td>Volume of those trades</td><td>{usd(w.activity.volumeUsd)}</td></tr>
          </tbody></table>
        </div>
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Profit and loss</h2>
          {w.pnl ? (
            <table><tbody>
              <tr><td>Realized</td><td style={{ color: pnlColor(w.pnl.realizedUsd) }}>{usd(w.pnl.realizedUsd)}</td></tr>
              <tr><td>Unrealized</td><td style={{ color: pnlColor(w.pnl.unrealizedUsd) }}>{usd(w.pnl.unrealizedUsd)}</td></tr>
              <tr><td>Tokens traded</td><td>{w.pnl.tokensTraded?.toLocaleString('en-US') ?? '—'}</td></tr>
            </tbody></table>
          ) : <p style={{ color: 'var(--muted)' }}>No trading history.</p>}
        </div>
      </div>

      <div className="card">
        <h2 style={{ marginTop: 0 }}>Biggest holdings</h2>
        {w.holdings.length === 0 ? <p style={{ color: 'var(--muted)' }}>Nothing CoinGecko can price.</p> : (
          <table>
            <thead><tr><th>Token</th><th>Amount</th><th>Value</th><th>Share</th><th>24h</th><th>Token liquidity</th></tr></thead>
            <tbody>{w.holdings.map((h) => (
              <tr key={h.mint}>
                <td><strong>{h.symbol}</strong> <span style={{ color: 'var(--muted)', fontSize: 12 }}>{h.native ? 'native' : short(h.mint)}</span></td>
                <td>{amount(h.balance)}</td>
                <td>{usd(h.valueUsd)}</td>
                <td>{w.totalValueUsd > 0 && h.valueUsd != null ? `${((h.valueUsd / w.totalValueUsd) * 100).toFixed(1)}%` : '—'}</td>
                <td style={{ color: pnlColor(h.change24hPct) }}>{h.change24hPct == null ? '—' : `${h.change24hPct > 0 ? '+' : ''}${h.change24hPct.toFixed(1)}%`}</td>
                <td>{usd(h.liquidityUsd)}{h.liquidityUsd != null && h.liquidityUsd < 100_000 ? <span className="error"> thin</span> : null}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </div>

      {w.pnl && w.pnl.tokens.length > 0 && (
        <div className="card">
          <h2 style={{ marginTop: 0 }}>PnL by token</h2>
          <table>
            <thead><tr><th>Token</th><th>Realized</th><th>Unrealized</th><th>Buys / sells</th><th>Bought / sold</th></tr></thead>
            <tbody>{w.pnl.tokens.map((t) => (
              <tr key={t.mint}>
                <td><strong>{t.symbol}</strong></td>
                <td style={{ color: pnlColor(t.realizedUsd) }}>{usd(t.realizedUsd)}</td>
                <td style={{ color: pnlColor(t.unrealizedUsd) }}>{usd(t.unrealizedUsd)}</td>
                <td>{t.buys.toLocaleString('en-US')} / {t.sells.toLocaleString('en-US')}</td>
                <td>{usd(t.boughtUsd)} / {usd(t.soldUsd)}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}

      {w.activity.recent.length > 0 && (
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Latest trades</h2>
          <table>
            <thead><tr><th>When</th><th>Trade</th><th>USD</th><th>DEX</th><th /></tr></thead>
            <tbody>{w.activity.recent.map((t) => (
              <tr key={t.txHash}>
                <td>{ago(t.at)}</td>
                <td>{t.kind === 'buy' ? 'Buy' : 'Sell'}: {amount(t.fromAmount)} {t.from} → {amount(t.toAmount)} {t.to}</td>
                <td>{usd(t.volumeUsd)}</td>
                <td>{t.dex ?? ''}</td>
                <td><a href={`https://solscan.io/tx/${t.txHash}`} target="_blank" rel="noreferrer">tx ↗</a></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </>
  );
}

/**
 * Wallet analysis from CoinGecko's wallet endpoints (balances, PnL, trades), with a rule-based profile and the live
 * holding campaigns the wallet could join. To try it: wallets trading Solana's trending pools right now.
 */
export function Wallets() {
  const active = useQuery({ queryKey: ['active-wallets'], queryFn: activeWallets, staleTime: 60_000 });
  const [address, setAddress] = useState('');
  const [data, setData] = useState<WalletAnalysis | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const analyse = async (a = address) => {
    const v = a.trim();
    if (!v) return;
    setAddress(v);
    setBusy(true);
    setError(null);
    try {
      setData(await analyzeWallet(v));
    } catch (e) {
      setData(null);
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="card">
        <h2 style={{ marginTop: 0 }}>Wallet analysis</h2>
        <p style={{ color: 'var(--muted)' }}>
          Any Solana wallet, read through CoinGecko&apos;s onchain wallet endpoints: its holdings valued with each token&apos;s pool
          liquidity, its realized and unrealized PnL per token, and its latest DEX trades. Fixed rules turn that into a profile (size,
          bot-like or human trading, stablecoin or long-tail heavy, in profit or loss) and match it against the live holding campaigns:
          who a campaign would reach, and at which tier.
        </p>
        <div className="row">
          <input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Solana wallet address" onKeyDown={(e) => e.key === 'Enter' && void analyse()} />
          <button disabled={busy || !address.trim()} onClick={() => void analyse()}>{busy ? 'Working…' : 'Analyse'}</button>
        </div>
        {error && <p className="error">{error}</p>}
      </div>

      {data && <Report w={data} />}

      <div className="card">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2 style={{ margin: 0 }}>Trading on Solana right now</h2>
          <button className="ghost" disabled={active.isFetching} onClick={() => void active.refetch()}>Refresh</button>
        </div>
        <p style={{ color: 'var(--muted)', fontSize: 13 }}>Twenty wallets from the latest trades in Solana&apos;s trending pools (CoinGecko). Bots are left out: each wallet&apos;s own trades are read first, and wallets trading a hundred times a day are skipped. Pick one to analyse it.</p>
        {active.isLoading && <p>Loading…</p>}
        {active.error && <p className="error">{describeError(active.error)}</p>}
        {active.data && (
          <table>
            <thead><tr><th>Wallet</th><th>Last trade</th><th>Pool</th><th>USD</th><th /></tr></thead>
            <tbody>{active.data.wallets.map((w) => (
              <tr key={w.address}>
                <td><code title={w.address}>{short(w.address)}</code></td>
                <td>{w.kind === 'buy' ? 'Bought' : 'Sold'} {w.symbol} · {ago(w.lastTradeAt)}</td>
                <td>{w.pool}{w.dex ? ` · ${w.dex}` : ''}</td>
                <td>{usd(w.volumeUsd)}</td>
                <td><button className="ghost" disabled={busy} onClick={() => { void analyse(w.address); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>Analyse</button></td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </div>
      <p style={{ color: 'var(--muted)', fontSize: 12 }}>Data provided by <a href={CG_URL} target="_blank" rel="noreferrer">CoinGecko</a></p>
    </>
  );
}
