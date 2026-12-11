import { useCallback, useEffect, useState } from 'react';
import { api, User } from '../api';
import { useToast } from '../ui/toast';

const STATUS_LABEL: Record<string, string> = { pending: 'Pending', active: 'Active', rejected: 'Rejected', disabled: 'Disabled' };

export function Admin({ refreshKey, onChanged }: { refreshKey: number; onChanged: () => void }) {
  const [users, setUsers] = useState<User[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const toast = useToast();

  const load = useCallback(async () => {
    try { setUsers((await api.adminUsers()).users); setErr(null); } catch (e) { setErr((e as Error).message); }
  }, []);
  useEffect(() => { load(); }, [load, refreshKey]);

  const set = async (u: User, status: string) => {
    try { await api.setUserStatus(u.id, status); toast(status === 'active' ? `${u.name} approved` : `${u.name}: ${STATUS_LABEL[status]}`); load(); onChanged(); }
    catch (e) { toast((e as Error).message); }
  };

  const pending = users?.filter((u) => u.status === 'pending') ?? [];
  const others = users?.filter((u) => u.status !== 'pending') ?? [];

  return (
    <main className="screen">
      <header className="head">
        <div>
          <h1 className="display h-day">Users</h1>
          <p className="h-sub">New accounts open only after you approve them.</p>
        </div>
      </header>
      {err && <div className="banner error" role="alert"><span className="grow">{err}</span><button className="btn" onClick={load}>Retry</button></div>}

      <h2 className="h-section">Waiting for approval {pending.length > 0 && <span className="badge" style={{ display: 'inline-block', marginLeft: 8 }}>{pending.length}</span>}</h2>
      {users && pending.length === 0 && <div className="empty"><b>No requests</b>When someone signs up, they'll appear here and you'll get a notification.</div>}
      {pending.map((u) => (
        <div className="prop" key={u.id} style={{ marginBottom: 10 }}>
          <p>{u.name} <span className="muted" style={{ fontWeight: 400 }}>· {u.email}</span></p>
          {u.reason && <p className="muted" style={{ fontWeight: 400, marginTop: -6 }}>"{u.reason}"</p>}
          <div className="row">
            <button className="btn primary" onClick={() => set(u, 'active')}>Approve</button>
            <button className="btn ghost" onClick={() => set(u, 'rejected')}>Reject</button>
          </div>
        </div>
      ))}

      <h2 className="h-section">All users</h2>
      <ul className="list">
        {others.map((u) => (
          <li key={u.id}>
            <div className="grow"><div className="blk-title">{u.name}{u.role === 'admin' ? ' (you)' : ''}</div><div className="blk-meta">{u.email} · {STATUS_LABEL[u.status] ?? u.status}</div></div>
            {u.role !== 'admin' && (u.status === 'active'
              ? <button className="btn ghost" onClick={() => { if (window.confirm(`Disable ${u.name}'s account?`)) set(u, 'disabled'); }}>Disable</button>
              : <button className="btn" onClick={() => set(u, 'active')}>Approve</button>)}
          </li>
        ))}
      </ul>
    </main>
  );
}
