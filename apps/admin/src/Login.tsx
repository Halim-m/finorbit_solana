import { useState } from 'react';
import { Logo } from './Logo';
import { ApiError, signInAdmin, signInDev, signInGoogle } from './api';

const MESSAGES: Record<string, string> = {
  invalid_admin_password: 'Parola yanlış.',
  rate_limited: 'Çok fazla deneme; bir dakika bekle.',
  not_found: 'Bu giriş bu sunucuda kapalı.',
  not_admin: 'Bu hesap yönetici listesinde değil.',
};

/** Same as the analytics panel: one admin password. The prototype secret and a Google token are kept below for later. */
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
      setError(e instanceof ApiError ? (MESSAGES[e.code] ?? e.code) : 'giriş yapılamadı');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main style={{ maxWidth: 420 }}>
      <h1 className="brand">
        <Logo size={34} />
        Finorbit yönetim
      </h1>
      <form
        className="card"
        onSubmit={(e) => {
          e.preventDefault();
          void run(() => signInAdmin(password));
        }}
      >
        <label>
          Yönetici parolası
          <input type="password" autoFocus autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <p><button type="submit" disabled={busy || !password}>Giriş</button></p>
      </form>
      {error && <p className="error">{error}</p>}

      <details>
        <summary>Diğer giriş yolları</summary>
        <div className="card">
          <h2>Prototip sırrı</h2>
          <div className="grid">
            <label>E-posta<input value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" /></label>
            <label>Geliştirme sırrı<input type="password" value={secret} onChange={(e) => setSecret(e.target.value)} /></label>
          </div>
          <p><button disabled={busy || !email.includes('@') || secret.length < 24} onClick={() => run(() => signInDev(email.trim(), secret.trim()))}>Giriş</button></p>
        </div>
        <div className="card">
          <h2>Google kimlik belirteci</h2>
          <label>ID token<textarea value={idToken} onChange={(e) => setIdToken(e.target.value)} /></label>
          <p><button className="ghost" disabled={busy || idToken.length < 20} onClick={() => run(() => signInGoogle(idToken.trim()))}>Google ile gir</button></p>
        </div>
      </details>
    </main>
  );
}
