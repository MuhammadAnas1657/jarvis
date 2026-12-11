import { useCallback, useEffect, useState } from 'react';
import { api, User } from '../api';
import { useToast } from '../ui/toast';

const STATUS_LABEL: Record<string, string> = { pending: 'Review mein', active: 'Active', rejected: 'Reject', disabled: 'Band' };

export function Admin({ refreshKey, onChanged }: { refreshKey: number; onChanged: () => void }) {
  const [users, setUsers] = useState<User[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const toast = useToast();

  const load = useCallback(async () => {
    try { setUsers((await api.adminUsers()).users); setErr(null); } catch (e) { setErr((e as Error).message); }
  }, []);
  useEffect(() => { load(); }, [load, refreshKey]);

  const set = async (u: User, status: string) => {
    try { await api.setUserStatus(u.id, status); toast(status === 'active' ? `${u.name} ko allow kar diya` : `${u.name}: ${STATUS_LABEL[status]}`); load(); onChanged(); }
    catch (e) { toast((e as Error).message); }
  };

  const pending = users?.filter((u) => u.status === 'pending') ?? [];
  const others = users?.filter((u) => u.status !== 'pending') ?? [];

  return (
    <main className="screen">
      <header className="head">
        <div>
          <h1 className="display h-day">Users</h1>
          <p className="h-sub">Naye account aap ke allow karne ke baad hi khulte hain.</p>
        </div>
      </header>
      {err && <div className="banner error" role="alert"><span className="grow">{err}</span><button className="btn" onClick={load}>Dobara</button></div>}

      <h2 className="h-section">Intezar mein {pending.length > 0 && <span className="badge" style={{ display: 'inline-block', marginLeft: 8 }}>{pending.length}</span>}</h2>
      {users && pending.length === 0 && <div className="empty"><b>Koi request nahi</b>Jab koi signup karega, yahan aur notification mein dikhega.</div>}
      {pending.map((u) => (
        <div className="prop" key={u.id} style={{ marginBottom: 10 }}>
          <p>{u.name} <span className="muted" style={{ fontWeight: 400 }}>· {u.email}</span></p>
          {u.reason && <p className="muted" style={{ fontWeight: 400, marginTop: -6 }}>"{u.reason}"</p>}
          <div className="row">
            <button className="btn primary" onClick={() => set(u, 'active')}>Allow karo</button>
            <button className="btn ghost" onClick={() => set(u, 'rejected')}>Reject</button>
          </div>
        </div>
      ))}

      <h2 className="h-section">Baqi users</h2>
      <ul className="list">
        {others.map((u) => (
          <li key={u.id}>
            <div className="grow"><div className="blk-title">{u.name}{u.role === 'admin' ? ' (aap)' : ''}</div><div className="blk-meta">{u.email} · {STATUS_LABEL[u.status] ?? u.status}</div></div>
            {u.role !== 'admin' && (u.status === 'active'
              ? <button className="btn ghost" onClick={() => { if (window.confirm(`${u.name} ka account band karein?`)) set(u, 'disabled'); }}>Band karo</button>
              : <button className="btn" onClick={() => set(u, 'active')}>Allow</button>)}
          </li>
        ))}
      </ul>
    </main>
  );
}
