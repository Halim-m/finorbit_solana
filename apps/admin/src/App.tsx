import { useState } from 'react';
import { Editor } from './Editor';
import { List } from './List';
import { Login } from './Login';
import { Logo } from './Logo';
import { Payout } from './Payout';
import { signOut, signedIn } from './api';

export function App() {
  const [authed, setAuthed] = useState(signedIn());
  const [editing, setEditing] = useState<number | null>(null); // null = list, 0 = new
  const [paying, setPaying] = useState<{ id: number; title: string } | null>(null);

  if (!authed) return <Login onDone={() => setAuthed(true)} />;
  const leave = () => {
    void signOut();
    setAuthed(false);
  };
  return (
    <main>
      <header>
        <h1 className="brand">
          <Logo size={30} />
          Finorbit yönetim
        </h1>
        <button className="ghost" onClick={leave}>Çıkış</button>
      </header>
      {paying ? (
        <Payout id={paying.id} title={paying.title} onBack={() => setPaying(null)} />
      ) : editing === null ? (
        <List onOpen={setEditing} onPayout={(id, title) => setPaying({ id, title })} onSignedOut={leave} />
      ) : (
        <Editor id={editing} onBack={() => setEditing(null)} onSaved={setEditing} />
      )}
    </main>
  );
}
