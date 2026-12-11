import { useState } from 'react';
import { api, Proposal } from '../api';
import { IconCheck, IconX } from './icons';
import { useToast } from './toast';

/** Changes the agent prepared wait here; nothing is saved until "Yes, do it". */
export function Proposals({ items, onDone }: { items: Proposal[]; onDone: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const toast = useToast();
  if (!items.length) return null;
  const act = async (p: Proposal, ok: boolean) => {
    setBusy(p.id);
    try {
      if (ok) await api.confirm(p.id); else await api.reject(p.id);
      toast(ok ? 'Saved' : 'Dismissed');
      onDone();
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="proposals" aria-label="Waiting for your confirmation">
      {items.map((p, i) => (
        <div className="prop" key={p.id} style={{ animationDelay: `${i * 60}ms` }}>
          <p>{p.summary}</p>
          <div className="row">
            <button className="btn primary" disabled={busy === p.id} onClick={() => act(p, true)}><IconCheck size={16} /> Yes, do it</button>
            <button className="btn ghost" disabled={busy === p.id} onClick={() => act(p, false)}><IconX size={16} /> No</button>
          </div>
        </div>
      ))}
    </div>
  );
}
