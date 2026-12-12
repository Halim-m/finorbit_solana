import { useState } from 'react';
import { Editor } from './Editor';
import { List } from './List';
import { Login } from './Login';
import { Logo } from './Logo';
import { signOut, signedIn } from './api';

export function App() {
  const [authed, setAuthed] = useState(signedIn());
  const [editing, setEditing] = useState<number | null>(null); // null = list, 0 = new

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
      {editing === null ? (
        <List onOpen={setEditing} onSignedOut={leave} />
      ) : (
        <Editor id={editing} onBack={() => setEditing(null)} onSaved={setEditing} />
      )}
    </main>
  );
}
