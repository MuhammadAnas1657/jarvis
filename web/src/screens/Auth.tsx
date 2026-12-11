import { useState } from 'react';
import { api, conn } from '../api';
import { isNative } from '../notify';
import { Logo } from '../ui/icons';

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
          <Logo size={56} className="mark" />
          <h1 className="display">Thanks, {name.split(' ')[0]}</h1>
          <div className="pending-box">
            <p style={{ margin: 0, fontSize: 17 }}>{pending}</p>
            <p className="muted" style={{ margin: '10px 0 0' }}>Once approved, log in with this email and password.</p>
          </div>
          <button className="btn wide" style={{ marginTop: 18 }} onClick={() => { setPending(null); setMode('login'); }}>Go to login</button>
        </div>
      </main>
    );
  }

  const valid = email.includes('@') && password.length >= 8 && (mode === 'login' || name.trim().length > 0);

  return (
    <main className="auth">
      <div className="auth-card">
        {onBack && <button className="linkbtn" style={{ marginBottom: 18, marginLeft: -4 }} onClick={onBack}>Back</button>}
        <Logo size={56} animate className="mark" />
        <h1 className="display">{mode === 'login' ? 'Welcome back' : 'Create your account'}</h1>
        <p className="sub">{mode === 'login' ? 'Log in with your email and password.' : 'Your account opens after a quick review. The admin is notified right away.'}</p>
        <form onSubmit={(e) => { e.preventDefault(); if (valid) submit(); }}>
          {mode === 'signup' && (
            <label className="field"><span>Name</span>
              <input className="input" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" />
            </label>
          )}
          <label className="field"><span>Email</span>
            <input className="input" type="email" autoComplete="email" inputMode="email" autoCapitalize="off" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
          </label>
          <label className="field"><span>Password</span>
            <input className="input" type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 8 characters" />
          </label>
          {mode === 'signup' && (
            <label className="field"><span>What will you use Jarvis for? (optional)</span>
              <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Balance university and my job" />
            </label>
          )}
          {isNative() && (
            <div style={{ marginBottom: 14 }}>
              <button type="button" className="linkbtn" onClick={() => setShowServer((v) => !v)}>{showServer ? 'Hide server' : 'Change server address'}</button>
              {showServer && <input className="input" style={{ marginTop: 8 }} inputMode="url" autoCapitalize="off" value={server} onChange={(e) => setServer(e.target.value)} placeholder="https://..." />}
            </div>
          )}
          {err && <div className="banner error" role="alert" style={{ marginTop: 0, marginBottom: 14 }}>{err}</div>}
          <button className="btn primary wide big" type="submit" disabled={busy || !valid}>
            {busy ? 'Please wait…' : mode === 'login' ? 'Log in' : 'Create account'}
          </button>
        </form>
        <p className="switch-link">
          {mode === 'login' ? 'New here?' : 'Already have an account?'}{' '}
          <button className="linkbtn" onClick={() => { setErr(null); setMode(mode === 'login' ? 'signup' : 'login'); }}>
            {mode === 'login' ? 'Create an account' : 'Log in'}
          </button>
        </p>
      </div>
    </main>
  );
}
