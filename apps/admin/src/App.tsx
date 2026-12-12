import type { CampaignInput } from '@finscope/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Analysis } from './Analysis';
import { Wallets } from './Wallets';
import { ApiError, signOut, signedIn, whoami } from './api';
import { Editor } from './Editor';
import { List } from './List';
import { Login } from './Login';
import { Logo } from './Logo';
import { Payout } from './Payout';

type View = { kind: 'list' } | { kind: 'edit'; id: number } | { kind: 'preview'; draft: CampaignInput } | { kind: 'payout'; id: number; title: string } | { kind: 'analysis' } | { kind: 'wallets' };

export function App() {
  const [authed, setAuthed] = useState(signedIn());
  const [view, setView] = useState<View>({ kind: 'list' });
  const role = useQuery({ queryKey: ['whoami', authed], queryFn: whoami, enabled: authed });

  const leave = () => {
    void signOut();
    setAuthed(false);
    setView({ kind: 'list' });
  };
  if (!authed) return <Login onDone={() => setAuthed(true)} />;
  if (role.error instanceof ApiError && role.error.status === 401) {
    leave();
    return null;
  }
  // until the role is known, act read-only: nothing is offered that the account may not do
  const readOnly = role.data?.role !== 'admin';
  const toList = () => setView({ kind: 'list' });

  return (
    <main>
      <header>
        <h1 className="brand">
          <Logo size={30} />
          Finorbit console
        </h1>
        <nav className="row">
          <button className={view.kind === 'analysis' || view.kind === 'wallets' ? 'ghost' : ''} onClick={toList}>Campaigns</button>
          <button className={view.kind === 'analysis' ? '' : 'ghost'} onClick={() => setView({ kind: 'analysis' })}>Token analysis</button>
          <button className={view.kind === 'wallets' ? '' : 'ghost'} onClick={() => setView({ kind: 'wallets' })}>Wallet analysis</button>
          <button className="ghost" onClick={leave}>Sign out</button>
        </nav>
      </header>
      {role.data?.role === 'jury' && (
        <div className="card notice">
          <strong>Jury view (read-only).</strong> Open any campaign with its questions and correct answers, the winners and payouts, analyse
          any Solana token or wallet with CoinGecko data, and preview the campaign Finorbit would draft for it. Saving, publishing, closing and paying are
          turned off for this account.
        </div>
      )}
      {role.error instanceof ApiError && role.error.code === 'not_admin' && <p className="error">This account is not on the admin list (ADMIN_EMAILS).</p>}

      {view.kind === 'wallets' ? (
        <Wallets />
      ) : view.kind === 'analysis' ? (
        <Analysis readOnly={readOnly} onDraft={(id) => setView({ kind: 'edit', id })} onPreview={(draft) => setView({ kind: 'preview', draft })} />
      ) : view.kind === 'payout' ? (
        <Payout id={view.id} title={view.title} readOnly={readOnly} onBack={toList} />
      ) : view.kind === 'edit' ? (
        <Editor id={view.id} readOnly={readOnly} onBack={toList} onSaved={(id) => setView({ kind: 'edit', id })} />
      ) : view.kind === 'preview' ? (
        <Editor id={0} preview={view.draft} readOnly onBack={toList} onSaved={() => undefined} />
      ) : (
        <List
          readOnly={readOnly}
          onOpen={(id) => setView({ kind: 'edit', id })}
          onPreview={(draft) => setView({ kind: 'preview', draft })}
          onPayout={(id, title) => setView({ kind: 'payout', id, title })}
          onSignedOut={leave}
        />
      )}
    </main>
  );
}
