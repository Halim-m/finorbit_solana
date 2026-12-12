import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Analysis } from './Analysis';
import { ApiError, signOut, signedIn, whoami } from './api';
import { Editor } from './Editor';
import { NavContext, type Nav, type View } from './lib/hooks';
import { fromHash, section, toHash } from './lib/route';
import { List } from './List';
import { Login } from './Login';
import { Logo } from './Logo';
import { AppUsers } from './pages/AppUsers';
import { Boards } from './pages/Boards';
import { Data } from './pages/Data';
import { Overview } from './pages/Overview';
import { People } from './pages/People';
import { Person } from './pages/Person';
import { Segments } from './pages/Segments';
import { Support } from './pages/Support';
import { System } from './pages/System';
import { Tasks } from './pages/Tasks';
import { Tracking } from './pages/Tracking';
import { Payout } from './Payout';
import { Wallets } from './Wallets';

type Section = View['kind'];
/** The navigation, grouped. `admin`: personal data, hidden from the jury entirely. */
const NAV: { group: string; items: { kind: Section; label: string; admin?: boolean }[] }[] = [
  { group: 'Analytics', items: [{ kind: 'overview', label: 'Overview' }, { kind: 'people', label: 'People' }, { kind: 'segments', label: 'Segments' }] },
  { group: 'Campaigns', items: [{ kind: 'list', label: 'All campaigns' }, { kind: 'tracking', label: 'Tracking' }, { kind: 'boards', label: 'Leaderboards' }, { kind: 'tasks', label: 'Tasks' }] },
  { group: 'CoinGecko', items: [{ kind: 'analysis', label: 'Token analysis' }, { kind: 'wallets', label: 'Wallet analysis' }] },
  { group: 'App', items: [{ kind: 'users', label: 'App users', admin: true }, { kind: 'support', label: 'Support', admin: true }] },
  { group: 'Operations', items: [{ kind: 'data', label: 'Data' }, { kind: 'system', label: 'System' }] },
];

const initialView = (): View => (typeof location === 'undefined' ? { kind: 'overview' } : fromHash(location.hash));

export function App() {
  const [authed, setAuthed] = useState(signedIn());
  const [view, setView] = useState<View>(initialView);
  const role = useQuery({ queryKey: ['whoami', authed], queryFn: whoami, enabled: authed });

  // the back button and a typed hash move between views (a rule or draft in memory is not in the hash)
  useEffect(() => {
    const onPop = () => setView(fromHash(location.hash));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const go = useCallback((v: View) => {
    setView(v);
    const hash = toHash(v);
    if (location.hash !== hash) history.pushState(null, '', hash);
    window.scrollTo({ top: 0 });
  }, []);

  // until the role is known, act read-only: nothing is offered that the account may not do
  const admin = role.data?.role === 'admin';
  const jury = role.data?.role === 'jury';
  const nav = useMemo<Nav>(() => ({ go, admin, jury }), [go, admin, jury]);

  const leave = () => {
    void signOut();
    setAuthed(false);
  };
  if (!authed) return <Login onDone={() => setAuthed(true)} />;
  if (role.error instanceof ApiError && role.error.status === 401) {
    leave();
    return null;
  }
  const readOnly = !admin;
  const toList = () => go({ kind: 'list' });
  const current = section(view);
  // personal data never renders for the jury, whatever the URL says
  const blocked = (view.kind === 'users' || view.kind === 'support') && !admin;

  return (
    <NavContext.Provider value={nav}>
      <main>
        <header className="top">
          <h1 className="brand">
            <Logo size={30} />
            Finorbit console
          </h1>
          <div className="row">
            {jury && <span className="pill jury">Jury · read-only</span>}
            <button className="ghost small" onClick={leave}>Sign out</button>
          </div>
        </header>
        <nav className="mainnav" aria-label="Console">
          {NAV.map((g) => {
            const items = g.items.filter((i) => !i.admin || admin);
            if (!items.length) return null;
            return (
              <div className="navgroup" key={g.group}>
                <span className="navlabel">{g.group}</span>
                {items.map((i) => (
                  <button key={i.kind} className={current === i.kind ? 'on' : ''} aria-current={current === i.kind ? 'page' : undefined}
                    onClick={() => go({ kind: i.kind } as View)}>
                    {i.label}
                  </button>
                ))}
              </div>
            );
          })}
        </nav>
        {jury && view.kind === 'overview' && (
          <div className="card notice">
            <strong>Jury view (read-only).</strong> Everything is open to read and try: build segments in People (in plain English, with the builder or as text),
            open any person, preview who a campaign&apos;s tiers would reach, browse the data and the jobs, analyse any Solana token or wallet with CoinGecko
            data. Saving, publishing, running jobs and paying are turned off for this account, and app users&apos; personal data is hidden.
          </div>
        )}
        {role.error instanceof ApiError && role.error.code === 'not_admin' && <p className="error">This account is not on the admin list (ADMIN_EMAILS).</p>}

        <div className="page">
          {blocked ? (
            role.isLoading ? <p className="muted">Loading…</p> : <p className="muted">This page holds personal data and is only open to full admins.</p>
          ) : view.kind === 'overview' ? (
            <Overview />
          ) : view.kind === 'people' ? (
            <People initialRule={view.rule} />
          ) : view.kind === 'person' ? (
            <Person key={view.id} id={view.id} rule={view.rule} />
          ) : view.kind === 'segments' ? (
            <Segments />
          ) : view.kind === 'tracking' ? (
            <Tracking id={view.id} />
          ) : view.kind === 'boards' ? (
            <Boards />
          ) : view.kind === 'tasks' ? (
            <Tasks />
          ) : view.kind === 'users' ? (
            <AppUsers />
          ) : view.kind === 'support' ? (
            <Support />
          ) : view.kind === 'data' ? (
            <Data tab={view.tab} />
          ) : view.kind === 'system' ? (
            <System />
          ) : view.kind === 'wallets' ? (
            <Wallets />
          ) : view.kind === 'analysis' ? (
            <Analysis readOnly={readOnly} onDraft={(id) => go({ kind: 'edit', id })} onPreview={(draft) => go({ kind: 'preview', draft })} />
          ) : view.kind === 'payout' ? (
            <Payout id={view.id} title={view.title} readOnly={readOnly} onBack={toList} />
          ) : view.kind === 'edit' ? (
            <Editor key={view.draft ? 'new-from-draft' : view.id} id={view.id} initial={view.draft} readOnly={readOnly} onBack={toList} onSaved={(id) => go({ kind: 'edit', id })} />
          ) : view.kind === 'preview' ? (
            <Editor id={0} preview={view.draft} previewNote={view.note} readOnly onBack={toList} onSaved={() => undefined} />
          ) : (
            <List
              readOnly={readOnly}
              onOpen={(id) => go({ kind: 'edit', id })}
              onPreview={(draft) => go({ kind: 'preview', draft })}
              onPayout={(id, title) => go({ kind: 'payout', id, title })}
              onSignedOut={leave}
            />
          )}
        </div>
      </main>
    </NavContext.Provider>
  );
}
