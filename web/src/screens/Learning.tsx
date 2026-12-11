import { useCallback, useEffect, useState } from 'react';
import { api, Card, LearningState } from '../api';
import { Sheet } from '../ui/Sheet';
import { IconCheck, IconDown, IconPlus, IconSpark, IconUp, IconX } from '../ui/icons';
import { useToast } from '../ui/toast';

const LEVELS: { id: Card['level']; label: string }[] = [
  { id: 'beginner', label: 'Beginner' }, { id: 'intermediate', label: 'Intermediate' }, { id: 'advanced', label: 'Advanced' },
];

export function Learning({ refreshKey, onChanged }: { refreshKey: number; onChanged: () => void }) {
  const [st, setSt] = useState<LearningState | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const toast = useToast();

  const load = useCallback(async () => {
    try { setSt(await api.learning()); setErr(null); } catch (e) { setErr((e as Error).message); }
  }, []);
  useEffect(() => { load(); }, [load, refreshKey]);

  const arrange = async () => {
    setBusy(true);
    try {
      const r = await api.arrange();
      toast(r.by === 'ai' ? 'Arranged by AI' : 'Arranged by level (add a Groq key for AI ordering)');
      await load(); onChanged();
    } catch (e) { toast((e as Error).message); } finally { setBusy(false); }
  };

  const move = async (i: number, dir: -1 | 1) => {
    if (!st) return;
    const ids = st.cards.map((c) => c.id);
    const j = i + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    try { setSt({ ...st, cards: (await api.reorder(ids)).cards }); onChanged(); } catch (e) { toast((e as Error).message); }
  };

  const card = st?.cards.find((c) => c.id === open) ?? null;

  return (
    <main className="screen">
      <header className="head">
        <div>
          <h1 className="display h-day">Learning</h1>
          <p className="h-sub">What you want to learn, in the right order, one step at a time.</p>
        </div>
      </header>
      {err && <div className="banner error" role="alert"><span className="grow">{err}</span><button className="btn" onClick={load}>Retry</button></div>}

      {st && (
        <div className="stat-line">
          <div><b className="num">{st.week.steps_done}</b>steps this week</div>
          <div><b className="num">{st.week.minutes_per_day}m</b>per day</div>
          <div><b className="num">{Math.round(st.week.target_minutes / 60)}h</b>weekly target</div>
        </div>
      )}

      <div className="row-btns" style={{ marginTop: 22 }}>
        <button className="btn primary" onClick={() => setAdding(true)}><IconPlus size={18} /> Add card</button>
        <button className="btn" disabled={busy || !st || st.cards.length < 2} onClick={arrange}>{busy ? 'Thinking…' : <><IconSpark /> Arrange order</>}</button>
      </div>

      {st && st.cards.length === 0 && (
        <div className="empty"><b>No cards yet</b>Make a card for anything you want to learn, like "React", "IELTS speaking" or "SQL joins". A roadmap is created for you.</div>
      )}

      <div style={{ marginTop: 10 }}>
        {st?.cards.map((c, i) => (
          <div key={c.id} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button className={`lc ${c.status === 'done' ? 'done' : ''}`} onClick={() => setOpen(c.id)}>
              <span className="n">{c.status === 'done' ? '✓' : i + 1}</span>
              <span>
                <span className="t" style={{ display: 'block' }}>{c.title}</span>
                {c.reason && <span className="r" style={{ display: 'block' }}>{c.reason}</span>}
                {c.status === 'paused' && <span className="r" style={{ display: 'block' }}>Paused</span>}
                <span className="prog" style={{ display: 'block' }}><i style={{ width: `${c.progress.percent}%` }} /></span>
                <span className="prog-meta" style={{ display: 'block' }}>{c.progress.done}/{c.progress.total} steps</span>
              </span>
            </button>
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              <button className="fact-x" aria-label={`Move ${c.title} up`} disabled={i === 0} onClick={() => move(i, -1)}><IconUp /></button>
              <button className="fact-x" aria-label={`Move ${c.title} down`} disabled={i === st.cards.length - 1} onClick={() => move(i, 1)}><IconDown /></button>
            </div>
          </div>
        ))}
      </div>

      {adding && <AddCard onClose={() => setAdding(false)} onSaved={(id) => { setAdding(false); load().then(() => setOpen(id)); onChanged(); }} />}
      {card && <Roadmap card={card} nextStep={st?.next?.card_id === card.id ? st.next.step_id : null}
        onClose={() => setOpen(null)} onChanged={() => { load(); onChanged(); }} />}
    </main>
  );
}

function AddCard({ onClose, onSaved }: { onClose: () => void; onSaved: (id: string) => void }) {
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [level, setLevel] = useState<Card['level']>('beginner');
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const save = async () => {
    setBusy(true);
    try {
      const r = await api.addCard(title.trim(), notes, level);
      toast(r.roadmap_by === 'ai' ? 'Card created with an AI roadmap' : 'Card created with a starter roadmap you can edit');
      onSaved(r.card.id);
    } catch (e) { toast((e as Error).message); setBusy(false); }
  };
  return (
    <Sheet title="New learning card" onClose={onClose}>
      <label className="field"><span>What do you want to learn?</span><input className="input" autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. React hooks" /></label>
      <label className="field"><span>Notes or links (optional)</span><textarea className="textarea" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Which course, how far, and why" /></label>
      <div className="field"><span style={{ display: 'block', fontSize: 14, color: 'var(--moss)', marginBottom: 6, fontWeight: 700 }}>Your current level</span>
        <div className="chips-pick">{LEVELS.map((l) => <button key={l.id} className="chip" aria-pressed={level === l.id} onClick={() => setLevel(l.id)}>{l.label}</button>)}</div>
      </div>
      <button className="btn primary wide" disabled={busy || !title.trim()} onClick={save}>{busy ? 'Building roadmap…' : 'Create card'}</button>
    </Sheet>
  );
}

function Roadmap({ card, nextStep, onClose, onChanged }: { card: Card; nextStep: string | null; onClose: () => void; onChanged: () => void }) {
  const [step, setStep] = useState('');
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const act = async (fn: () => Promise<unknown>, msg?: string) => {
    setBusy(true);
    try { await fn(); if (msg) toast(msg); onChanged(); } catch (e) { toast((e as Error).message); } finally { setBusy(false); }
  };
  const remaining = card.steps.filter((s) => !s.done).length;
  return (
    <Sheet title={card.title} onClose={onClose}>
      <p className="muted" style={{ marginTop: 0 }}>
        {card.progress.done} done, {remaining} to go{card.status === 'done' ? '. Completed!' : ''}{card.notes ? `. ${card.notes}` : ''}
      </p>
      <div className="prog"><i style={{ width: `${card.progress.percent}%` }} /></div>
      {card.steps.length === 0 && <div className="empty"><b>The roadmap is empty</b>Add steps below or generate a roadmap.</div>}
      <ol className="road" aria-label="Roadmap">
        {card.steps.map((s) => {
          const here = s.id === nextStep;
          return (
            <li key={s.id} className={`${s.done ? 'done' : ''} ${here ? 'here' : ''}`}>
              <button className={`check ${s.done ? 'on' : ''}`} aria-pressed={s.done} aria-label={`${s.title}: ${s.done ? 'done' : 'mark done'}`}
                onClick={() => act(() => api.setStep(card.id, s.id, !s.done))}><IconCheck /></button>
              <span className="st">{s.title}{here && <span className="here-tag">Today</span>}</span>
              <button className="x" aria-label={`Remove ${s.title}`} onClick={() => act(() => api.deleteStep(card.id, s.id))}><IconX size={16} /></button>
            </li>
          );
        })}
      </ol>
      <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
        <input className="input" value={step} onChange={(e) => setStep(e.target.value)} placeholder="New step"
          onKeyDown={(e) => { if (e.key === 'Enter' && step.trim()) { act(() => api.addStep(card.id, step.trim())); setStep(''); } }} />
        <button className="btn" disabled={!step.trim() || busy} aria-label="Add step" onClick={() => { act(() => api.addStep(card.id, step.trim())); setStep(''); }}><IconPlus size={20} /></button>
      </div>
      <div className="row-btns" style={{ marginTop: 18 }}>
        <button className="btn" disabled={busy} onClick={() => {
          if (card.steps.length && !window.confirm('Replace the current steps with a new roadmap?')) return;
          act(() => api.roadmap(card.id, true), 'New roadmap created');
        }}>Regenerate roadmap</button>
        <button className="btn ghost" disabled={busy} onClick={() => act(() => api.patchCard(card.id, { status: card.status === 'paused' ? 'active' : 'paused' }))}>
          {card.status === 'paused' ? 'Resume' : 'Pause'}</button>
        <button className="btn ghost" style={{ color: 'var(--brick)' }} disabled={busy} onClick={() => {
          if (window.confirm(`Delete the "${card.title}" card?`)) act(() => api.deleteCard(card.id), 'Card deleted').then(onClose);
        }}>Delete</button>
      </div>
    </Sheet>
  );
}
