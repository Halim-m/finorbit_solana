import { useState } from 'react';
import { Logo } from './Logo';
import { ApiError, signInAdmin, signInDev, signInGoogle } from './api';

const MESSAGES: Record<string, string> = {
  invalid_admin_password: 'Wrong password.',
  rate_limited: 'Too many attempts; wait a minute.',
  not_found: 'This sign-in is turned off on this server.',
  not_admin: 'This account is not on the admin list.',
};

/** One admin password (or the jury's read-only password). The prototype secret and a Google token are kept below. */
export function Login({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState('');
  const [email, setEmail] = useState('');
  const [secret, setSecret] = useState('');
  const [idToken, setIdToken] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await action();
      onDone();
    } catch (e) {
      setError(e instanceof ApiError ? (MESSAGES[e.code] ?? e.code) : 'could not sign in');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main style={{ maxWidth: 420 }}>
      <h1 className="brand">
        <Logo size={34} />
        Finorbit console
      </h1>
      <form
        className="card"
        onSubmit={(e) => {
          e.preventDefault();
          void run(() => signInAdmin(password));
        }}
      >
        <label>
          Password
          <input type="password" autoFocus autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <p><button type="submit" disabled={busy || !password}>Sign in</button></p>
        <p style={{ color: 'var(--muted)', fontSize: 13, margin: 0 }}>Hackathon judges: the read-only jury password is in our submission notes.</p>
      </form>
      {error && <p className="error">{error}</p>}

      <details>
        <summary>Other ways to sign in</summary>
        <div className="card">
          <h2>Prototype secret</h2>
          <div className="grid">
            <label>Email<input value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" /></label>
            <label>Dev secret<input type="password" value={secret} onChange={(e) => setSecret(e.target.value)} /></label>
          </div>
          <p><button disabled={busy || !email.includes('@') || secret.length < 24} onClick={() => run(() => signInDev(email.trim(), secret.trim()))}>Sign in</button></p>
        </div>
        <div className="card">
          <h2>Google ID token</h2>
          <label>ID token<textarea value={idToken} onChange={(e) => setIdToken(e.target.value)} /></label>
          <p><button className="ghost" disabled={busy || idToken.length < 20} onClick={() => run(() => signInGoogle(idToken.trim()))}>Sign in with Google</button></p>
        </div>
      </details>
    </main>
  );
}
