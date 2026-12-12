import type { CampaignInput } from '@finscope/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ApiError, campaignFromCoinGecko, listCampaigns, previewFromCoinGecko } from './api';

export const CG_URL = 'https://www.coingecko.com/?utm_source=finorbit&utm_medium=referral';
/** A mint is base58 and long; a coin id is short, lowercase, with dashes. */
export const coinOrMint = (v: string) => (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(v) ? { mint: v } : { coinId: v.toLowerCase() });

export const MESSAGES: Record<string, string> = {
  read_only: 'Read-only: the jury account cannot change anything.',
  coin_not_found: 'CoinGecko does not know this coin id.',
  token_not_found: 'CoinGecko has no Solana token at this address.',
  no_solana_mint: 'This coin has no token on Solana.',
  market_unavailable: 'CoinGecko cannot be reached right now; try again in a moment.',
  invalid_query: 'Enter a CoinGecko coin id (e.g. bonk) or a Solana mint address.',
  invalid_wallet: 'Enter a Solana wallet address.',
  rate_limited: 'Too many requests; wait a minute.',
};
export const describeError = (e: unknown) => (e instanceof ApiError ? (MESSAGES[e.code] ?? e.code) : (e as Error).message);

/**
 * A CoinGecko coin id ("bonk") or a Solana mint: a draft with content, key facts and questions computed from its data.
 * The jury account gets the same draft as a preview, not saved.
 */
function FromCoinGecko({ readOnly, onCreated, onPreview }: { readOnly: boolean; onCreated: (id: number) => void; onPreview: (draft: CampaignInput) => void }) {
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
      if (readOnly) {
        onPreview(await previewFromCoinGecko(coinOrMint(v)));
      } else {
        const made = await campaignFromCoinGecko(coinOrMint(v));
        await queryClient.invalidateQueries({ queryKey: ['campaigns'] });
        onCreated(made.id);
      }
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="card">
      <h2>Create from CoinGecko</h2>
      <p style={{ color: 'var(--muted)' }}>
        Enter a CoinGecko coin id (e.g. <code>bonk</code>) or a Solana mint address. The intro text, a key-facts section and 5–8 multiple-choice
        questions are computed from CoinGecko data, with the answers computed on the server: no LLM, the same data always gives the same quiz.
        {readOnly ? ' As the jury you get a preview; nothing is saved.' : ' A draft opens; review it before publishing.'}
      </p>
      <div className="row">
        <input value={value} onChange={(e) => setValue(e.target.value)} placeholder="bonk · DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263" onKeyDown={(e) => e.key === 'Enter' && void create()} />
        <button disabled={busy || !value.trim()} onClick={() => void create()}>{busy ? 'Working…' : readOnly ? 'Preview campaign' : 'Create draft'}</button>
      </div>
      {error && <p className="error">{error}</p>}
      <p style={{ color: 'var(--muted)', fontSize: 12 }}>Data provided by <a href={CG_URL} target="_blank" rel="noreferrer">CoinGecko</a></p>
    </div>
  );
}

const LABEL = { draft: 'draft', published: 'live', closed: 'closed' } as const;

export function List({ readOnly, onOpen, onPreview, onPayout, onSignedOut }: {
  readOnly: boolean;
  onOpen: (id: number) => void;
  onPreview: (draft: CampaignInput) => void;
  onPayout: (id: number, title: string) => void;
  onSignedOut: () => void;
}) {
  const query = useQuery({ queryKey: ['campaigns'], queryFn: listCampaigns });
  if (query.error instanceof ApiError && query.error.status === 401) onSignedOut();
  if (query.error instanceof ApiError && query.error.code === 'not_admin') return null;
  return (
    <>
      {!readOnly && <div className="row"><button onClick={() => onOpen(0)}>New campaign</button></div>}
      <FromCoinGecko readOnly={readOnly} onCreated={onOpen} onPreview={onPreview} />
      <h2>Campaigns</h2>
      {query.isLoading && <p>Loading…</p>}
      {query.error && <p className="error">Could not load: {describeError(query.error)}</p>}
      {query.data?.campaigns.map((c) => (
        <div className="card row" key={c.id} style={{ justifyContent: 'space-between' }}>
          <div>
            <strong>{c.title.en}</strong> <span className={`pill ${c.status}`}>{LABEL[c.status]}</span>
            {c.isOnboarding && <span className="pill"> intro</span>}
            <div style={{ color: 'var(--muted)' }}>#{c.id}{c.opensAt ? ` · opens ${new Date(c.opensAt).toLocaleString('en-GB')}` : ''}</div>
          </div>
          <div className="row">
            {c.status === 'closed' && !c.isOnboarding && <button onClick={() => onPayout(c.id, c.title.en)}>Payout</button>}
            <button className="ghost" onClick={() => onOpen(c.id)}>Open</button>
          </div>
        </div>
      ))}
    </>
  );
}
