import { useState } from 'react';
import { api, conn } from '../api';
import { isNative } from '../notify';
import { Mark } from '../ui/icons';

type Mode = 'login' | 'signup';

export function Auth({ mode: initial, onLoggedIn, onBack }: { mode: Mode; onLoggedIn: () => void; onBack?: () => void }) {
  const [mode, setMode] = useState<Mode>(initial);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [showServer, setShowServer] = useState(false);
  const [server, setServer] = useState(conn.server);

  const submit = async () => {
    setBusy(true); setErr(null);
    if (showServer) conn.setServer(server);
    try {
      if (mode === 'signup') {
        const r = await api.signup(email, password, name, reason);
        if (r.token) { conn.setToken(r.token); onLoggedIn(); return; }
        setPending(r.message);
      } else {
        const r = await api.login(email, password);
        conn.setToken(r.token);
        onLoggedIn();
      }
    } catch (e) {
      setErr((e as Error).message);
    } finally { setBusy(false); }
  };

  if (pending) {
    return (
      <main className="auth">
        <div className="auth-card">
          <Mark />
          <h1 className="display">Shukriya, {name.split(' ')[0]}</h1>
          <div className="pending-box">
            <p style={{ margin: 0, fontSize: 17 }}>{pending}</p>
            <p className="muted" style={{ margin: '10px 0 0' }}>Approve hone ke baad isi email aur password se login karein.</p>
          </div>
          <button className="btn wide" style={{ marginTop: 18 }} onClick={() => { setPending(null); setMode('login'); }}>Login par jao</button>
        </div>
      </main>
    );
  }

  const valid = email.includes('@') && password.length >= 8 && (mode === 'login' || name.trim().length > 0);

  return (
    <main className="auth">
      <div className="auth-card">
        {onBack && <button className="linkbtn" style={{ marginBottom: 18, marginLeft: -4 }} onClick={onBack}>Wapas</button>}
        <Mark />
        <h1 className="display">{mode === 'login' ? 'Wapas aaye' : 'Account banao'}</h1>
        <p className="sub">{mode === 'login' ? 'Apne email aur password se login karein.' : 'Account review ke baad khulega. Admin ko foran pata chal jata hai.'}</p>
        <form onSubmit={(e) => { e.preventDefault(); if (valid) submit(); }}>
          {mode === 'signup' && (
            <label className="field"><span>Naam</span>
              <input className="input" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Aap ka naam" />
            </label>
          )}
          <label className="field"><span>Email</span>
            <input className="input" type="email" autoComplete="email" inputMode="email" autoCapitalize="off" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="aap@example.com" />
          </label>
          <label className="field"><span>Password</span>
            <input className="input" type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Kam az kam 8 characters" />
          </label>
          {mode === 'signup' && (
            <label className="field"><span>Jarvis kyun use karna hai? (optional)</span>
              <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Jaise: uni aur job ka routine set karna hai" />
            </label>
          )}
          {isNative() && (
            <div style={{ marginBottom: 14 }}>
              <button type="button" className="linkbtn" onClick={() => setShowServer((v) => !v)}>{showServer ? 'Server chhupao' : 'Server address badlo'}</button>
              {showServer && <input className="input" style={{ marginTop: 8 }} inputMode="url" autoCapitalize="off" value={server} onChange={(e) => setServer(e.target.value)} placeholder="https://..." />}
            </div>
          )}
          {err && <div className="banner error" role="alert" style={{ marginTop: 0, marginBottom: 14 }}>{err}</div>}
          <button className="btn primary wide big" type="submit" disabled={busy || !valid}>
            {busy ? 'Ruko…' : mode === 'login' ? 'Login' : 'Account banao'}
          </button>
        </form>
        <p className="switch-link">
          {mode === 'login' ? 'Account nahi hai?' : 'Pehle se account hai?'}{' '}
          <button className="linkbtn" onClick={() => { setErr(null); setMode(mode === 'login' ? 'signup' : 'login'); }}>
            {mode === 'login' ? 'Account banao' : 'Login karo'}
          </button>
        </p>
      </div>
    </main>
  );
}
