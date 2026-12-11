import { useState } from 'react';
import { api, Proposal } from '../api';
import { useToast } from './toast';

/** Agent changes wait here until Anas confirms. Nothing is saved before "Haan, kar do". */
export function Proposals({ items, onDone }: { items: Proposal[]; onDone: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const toast = useToast();
  if (!items.length) return null;
  const act = async (p: Proposal, ok: boolean) => {
    setBusy(p.id);
    try {
      if (ok) await api.confirm(p.id); else await api.reject(p.id);
      toast(ok ? 'Save ho gaya' : 'Chhor diya');
      onDone();
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="proposals" aria-label="Confirm karna hai">
      {items.map((p) => (
        <div className="prop" key={p.id}>
          <p>{p.summary}</p>
          <div className="row">
            <button className="btn primary" disabled={busy === p.id} onClick={() => act(p, true)}>Haan, kar do</button>
            <button className="btn ghost" disabled={busy === p.id} onClick={() => act(p, false)}>Nahi</button>
          </div>
        </div>
      ))}
    </div>
  );
}
