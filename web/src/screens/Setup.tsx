import { useState } from 'react';
import { api, conn } from '../api';
import { isNative } from '../notify';
import { Mark } from '../ui/icons';

export function Setup({ onDone }: { onDone: () => void }) {
  const [server, setServer] = useState(conn.server || (import.meta.env.VITE_DEFAULT_SERVER as string | undefined) || (isNative() ? 'https://' : ''));
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const connect = async () => {
    setBusy(true); setErr(null);
    const base = server.trim().replace(/\/+$/, '');
    try {
      const h = await api.health(base);
      if (!h.auth_configured) throw new Error('Server par JARVIS_TOKEN set nahi hai (Vercel → Settings → Environment Variables).');
      conn.save(base, token);
      await api.today();
      onDone();
    } catch (e) {
      conn.clear();
      const m = (e as Error).message;
      setErr(m.includes('Wrong token') ? 'Token ghalat hai.' : m.includes('fetch') || m.includes('JSON') ? 'Is address par Jarvis server nahi mila.' : m);
    } finally { setBusy(false); }
  };

  return (
    <main className="setup">
      <Mark />
      <h1 className="display">Jarvis</h1>
      <p>Aap ka routine, reminders aur awaaz wala saathi. Pehle apne server se jodein.</p>
      {(isNative() || conn.server) && (
        <label className="field"><span>Server address</span>
          <input className="input" inputMode="url" autoCapitalize="off" autoCorrect="off" value={server} onChange={(e) => setServer(e.target.value)} placeholder="https://jarvis-xyz.vercel.app" />
        </label>
      )}
      <label className="field"><span>Token</span>
        <input className="input" type="password" autoCapitalize="off" value={token} onChange={(e) => setToken(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && connect()} placeholder="Vercel mein rakha hua JARVIS_TOKEN" />
      </label>
      {err && <div className="banner error" role="alert" style={{ marginTop: 0, marginBottom: 16 }}>{err}</div>}
      <button className="btn primary wide" disabled={busy || !token.trim()} onClick={connect}>{busy ? 'Jod raha hoon…' : 'Connect karo'}</button>
    </main>
  );
}
