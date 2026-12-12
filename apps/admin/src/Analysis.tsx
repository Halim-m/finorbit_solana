import type { CampaignInput, HealthCheck, TokenAnalysis } from '@finscope/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { analyzeToken, campaignFromCoinGecko, previewFromCoinGecko } from './api';
import { CG_URL, coinOrMint, describeError } from './List';

const usd = (v: number | null | undefined) => {
  if (v == null || !Number.isFinite(v)) return '—';
  const a = Math.abs(v);
  if (a >= 1e9) return `$${(v / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `$${(v / 1e6).toFixed(2)}M`;
  if (a >= 1e4) return `$${(v / 1e3).toFixed(1)}K`;
  if (a >= 1) return `$${v.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
  return v === 0 ? '$0' : `$${v.toPrecision(3)}`;
};
const pct = (v: number | null | undefined) => (v == null ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(2)}%`);
const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
const COLOR: Record<HealthCheck['level'], string> = { good: 'var(--green)', watch: 'var(--yellow)', risk: 'var(--red)' };
const RISK = { low: 'Low risk', medium: 'Medium risk', high: 'High risk' } as const;
const SCORE_PARTS = ['pool', 'transaction', 'creation', 'info', 'holders'] as const;
const EXAMPLES = ['bonk', 'jupiter-exchange-solana', 'dogwifcoin', 'popcat'];

/**
 * Token analysis from CoinGecko alone: the market card, a rule-based health card and the biggest holders of any Solana
 * token, by coin id or mint. From here a campaign about the token is one click (a preview for the jury).
 */
export function Analysis({ readOnly, onDraft, onPreview }: { readOnly: boolean; onDraft: (id: number) => void; onPreview: (draft: CampaignInput) => void }) {
  const queryClient = useQueryClient();
  const [query, setQuery] = useState('');
  const [data, setData] = useState<TokenAnalysis | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const analyse = async (q = query) => {
    const v = q.trim();
    if (!v) return;
    setQuery(v);
    setBusy(true);
    setError(null);
    try {
      setData(await analyzeToken(v));
    } catch (e) {
      setData(null);
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };
  const campaign = async () => {
    if (!data) return;
    setBusy(true);
    setError(null);
    try {
      const body = coinOrMint(data.market.mint);
      if (readOnly) onPreview(await previewFromCoinGecko(body));
      else {
        const made = await campaignFromCoinGecko(body);
        await queryClient.invalidateQueries({ queryKey: ['campaigns'] });
        onDraft(made.id);
      }
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  const m = data?.market;
  const h = data?.health;
  const order = { risk: 0, watch: 1, good: 2 } as const;
  return (
    <>
      <div className="card">
        <h2 style={{ marginTop: 0 }}>Token analysis</h2>
        <p style={{ color: 'var(--muted)' }}>
          Any Solana token, by CoinGecko coin id or mint. The market card comes from CoinGecko&apos;s coin and onchain token endpoints; the
          health card applies fixed rules to CoinGecko onchain data (contract authorities, honeypot flag, holder concentration, deployer
          holding, liquidity, pool age, 24h buys and sells, volume against liquidity, volatility, distance from the all-time high, circulating
          supply); the holders table is CoinGecko&apos;s top holders. No LLM: the same data always gives the same reading.
        </p>
        <div className="row">
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="bonk · JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN" onKeyDown={(e) => e.key === 'Enter' && void analyse()} />
          <button disabled={busy || !query.trim()} onClick={() => void analyse()}>{busy ? 'Working…' : 'Analyse'}</button>
        </div>
        <p className="row" style={{ fontSize: 13, color: 'var(--muted)' }}>
          Try: {EXAMPLES.map((x) => <button key={x} className="ghost" style={{ padding: '2px 8px' }} onClick={() => void analyse(x)}>{x}</button>)}
        </p>
        {error && <p className="error">{error}</p>}
      </div>

      {m && h && (
        <>
          <div className="grid">
            <div className="card">
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <div className="row">
                  {m.imageUrl && <img src={m.imageUrl} alt="" width={32} height={32} style={{ borderRadius: 8 }} />}
                  <strong style={{ fontSize: 18 }}>{m.name}</strong> <span style={{ color: 'var(--muted)' }}>{m.symbol}</span>
                </div>
                <span className="pill">{pct(m.change24hPct)} 24h</span>
              </div>
              <p style={{ fontSize: 26, margin: '8px 0', fontFamily: 'ui-monospace, monospace' }}>{usd(m.priceUsd)}</p>
              <table><tbody>
                <tr><td>{m.marketCapUsd ? 'Market cap' : 'FDV'}</td><td>{usd(m.marketCapUsd ?? m.fdvUsd)}</td></tr>
                <tr><td>Volume 24h</td><td>{usd(m.volume24hUsd)}</td></tr>
                {m.topPool && <tr><td>Deepest pool</td><td>{usd(m.topPool.liquidityUsd)} · {m.topPool.dex}</td></tr>}
                <tr><td>Mint</td><td><a href={m.links.explorer} target="_blank" rel="noreferrer"><code>{short(m.mint)}</code></a></td></tr>
              </tbody></table>
              <p className="row" style={{ fontSize: 13 }}>
                {m.links.coingecko && <a href={m.links.coingecko} target="_blank" rel="noreferrer">CoinGecko ↗</a>}
                {m.links.homepage && <a href={m.links.homepage} target="_blank" rel="noreferrer">Website ↗</a>}
                {m.links.twitter && <a href={m.links.twitter} target="_blank" rel="noreferrer">X ↗</a>}
              </p>
            </div>

            <div className="card">
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <strong style={{ fontSize: 18 }}>Health</strong>
                <span className="pill" style={{ background: h.risk === 'low' ? 'var(--green)' : h.risk === 'medium' ? 'var(--yellow)' : 'var(--red)', color: h.risk === 'medium' ? '#15130f' : '#fff' }}>{RISK[h.risk]}</span>
              </div>
              {h.gtScore !== null && (
                <>
                  <p style={{ margin: '8px 0 4px' }}>GeckoTerminal score <strong>{Math.round(h.gtScore)}/100</strong>{h.gtVerified ? ' · verified' : ''}</p>
                  {h.gtScoreDetails && (
                    <table><tbody>
                      {SCORE_PARTS.map((k) => (
                        <tr key={k}><td style={{ textTransform: 'capitalize' }}>{k}</td><td>
                          <div style={{ background: 'var(--paper)', border: '1px solid var(--muted)', borderRadius: 6, height: 10, width: 140, display: 'inline-block', verticalAlign: 'middle' }}>
                            <div style={{ width: `${Math.max(0, Math.min(100, h.gtScoreDetails![k]))}%`, height: '100%', background: 'var(--ink)', borderRadius: 5 }} />
                          </div> {Math.round(h.gtScoreDetails![k])}
                        </td></tr>
                      ))}
                    </tbody></table>
                  )}
                </>
              )}
              <p style={{ color: 'var(--muted)', fontSize: 13 }}>
                Holders: {h.holdersCount?.toLocaleString('en-US') ?? '—'} · top 10 hold {h.top10Pct != null ? `${h.top10Pct.toFixed(1)}%` : '—'}
              </p>
            </div>
          </div>

          <div className="card">
            <h2 style={{ marginTop: 0 }}>Checks</h2>
            <table><tbody>
              {[...h.checks].sort((a, b) => order[a.level] - order[b.level]).map((c) => (
                <tr key={c.id}>
                  <td style={{ width: 90 }}><span className="pill" style={{ background: COLOR[c.level], color: c.level === 'watch' ? '#15130f' : '#fff' }}>{c.level}</span></td>
                  <td><strong>{c.title.en}</strong><div style={{ color: 'var(--muted)', fontSize: 13 }}>{c.detail.en}</div></td>
                </tr>
              ))}
            </tbody></table>
            <p style={{ color: 'var(--muted)', fontSize: 12 }}>Rule-based reading of market data, not financial advice. The same card is shown to players on every campaign page.</p>
          </div>

          <div className="card">
            <h2 style={{ marginTop: 0 }}>Biggest holders</h2>
            {data.holders.length === 0 ? <p style={{ color: 'var(--muted)' }}>CoinGecko has no holder list for this token.</p> : (
              <table>
                <thead><tr><th>#</th><th>Wallet</th><th>Label</th><th>Share</th><th>Value</th></tr></thead>
                <tbody>
                  {data.holders.slice(0, 20).map((x) => (
                    <tr key={x.address}>
                      <td>{x.rank}</td>
                      <td><a href={`https://solscan.io/account/${x.address}`} target="_blank" rel="noreferrer"><code>{short(x.address)}</code></a></td>
                      <td>{x.label ?? ''}</td>
                      <td>{x.percentage != null ? `${x.percentage.toFixed(2)}%` : '—'}</td>
                      <td>{usd(x.valueUsd)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <p style={{ color: 'var(--muted)', fontSize: 13 }}>A list campaign can target exactly these wallets: in the campaign editor, “Fetch biggest holders” pastes them as its eligible list (LP and pool addresses left out).</p>
          </div>

          <div className="card row" style={{ justifyContent: 'space-between' }}>
            <span>Run a quiz campaign about {m.symbol}: brief, key facts and questions computed from this data.</span>
            <button disabled={busy} onClick={() => void campaign()}>{readOnly ? 'Preview the campaign' : 'Create draft campaign'}</button>
          </div>
          <p style={{ color: 'var(--muted)', fontSize: 12 }}>Data provided by <a href={CG_URL} target="_blank" rel="noreferrer">CoinGecko</a></p>
        </>
      )}
    </>
  );
}
