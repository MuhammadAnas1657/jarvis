import { useCallback, useEffect, useState } from 'react';
import { api, Card, LearningState } from '../api';
import { Sheet } from '../ui/Sheet';
import { IconCheck, IconDown, IconPlus, IconUp, IconX } from '../ui/icons';
import { useToast } from '../ui/toast';

const LEVELS: { id: Card['level']; label: string }[] = [
  { id: 'beginner', label: 'Shuruaat' }, { id: 'intermediate', label: 'Darmiyana' }, { id: 'advanced', label: 'Advanced' },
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
      toast(r.by === 'ai' ? 'AI ne tarteeb laga di' : 'Level ke hisaab se tarteeb lagi (AI ke liye Groq key chahiye)');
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
          <h1 className="display h-day">Seekhna</h1>
          <p className="h-sub">Jo seekhna hai, sahi tarteeb mein, ek ek qadam.</p>
        </div>
      </header>
      {err && <div className="banner error" role="alert"><span className="grow">{err}</span><button className="btn" onClick={load}>Dobara</button></div>}

      {st && (
        <div className="stat-line">
          <div><b className="num">{st.week.steps_done}</b>steps is hafte</div>
          <div><b className="num">{st.week.minutes_per_day}m</b>roz ka waqt</div>
          <div><b className="num">{Math.round(st.week.target_minutes / 60)}h</b>hafte ka target</div>
        </div>
      )}

      <div className="row-btns" style={{ marginTop: 22 }}>
        <button className="btn primary" onClick={() => setAdding(true)}><IconPlus size={18} /> Card add karo</button>
        <button className="btn" disabled={busy || !st || st.cards.length < 2} onClick={arrange}>{busy ? 'Soch raha hai…' : 'Tarteeb lagao'}</button>
      </div>

      {st && st.cards.length === 0 && (
        <div className="empty"><b>Abhi koi card nahi</b>Jo bhi seekhna hai — "React", "IELTS speaking", "SQL joins" — card bana do. Roadmap khud ban jayega.</div>
      )}

      <div style={{ marginTop: 10 }}>
        {st?.cards.map((c, i) => (
          <div key={c.id} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button className={`lc ${c.status === 'done' ? 'done' : ''}`} onClick={() => setOpen(c.id)}>
              <span className="n">{c.status === 'done' ? '✓' : i + 1}</span>
              <span>
                <span className="t" style={{ display: 'block' }}>{c.title}</span>
                {c.reason && <span className="r" style={{ display: 'block' }}>{c.reason}</span>}
                {c.status === 'paused' && <span className="r" style={{ display: 'block' }}>Ruka hua</span>}
                <span className="prog" style={{ display: 'block' }}><i style={{ width: `${c.progress.percent}%` }} /></span>
                <span className="prog-meta" style={{ display: 'block' }}>{c.progress.done}/{c.progress.total} steps</span>
              </span>
            </button>
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              <button className="fact-x" aria-label={`${c.title} upar`} disabled={i === 0} onClick={() => move(i, -1)}><IconUp /></button>
              <button className="fact-x" aria-label={`${c.title} neeche`} disabled={i === st.cards.length - 1} onClick={() => move(i, 1)}><IconDown /></button>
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
      toast(r.roadmap_by === 'ai' ? 'Card aur AI roadmap ban gaya' : 'Card ban gaya — template roadmap lagaya, edit kar sakte hain');
      onSaved(r.card.id);
    } catch (e) { toast((e as Error).message); setBusy(false); }
  };
  return (
    <Sheet title="Naya learning card" onClose={onClose}>
      <label className="field"><span>Kya seekhna hai?</span><input className="input" autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Jaise: React hooks" /></label>
      <label className="field"><span>Notes / links (optional)</span><textarea className="textarea" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Kis course se, kis had tak, kyun" /></label>
      <div className="field"><span style={{ display: 'block', fontSize: 14, color: 'var(--moss)', marginBottom: 6, fontWeight: 700 }}>Abhi kahan ho?</span>
        <div className="chips-pick">{LEVELS.map((l) => <button key={l.id} className="chip" aria-pressed={level === l.id} onClick={() => setLevel(l.id)}>{l.label}</button>)}</div>
      </div>
      <button className="btn primary wide" disabled={busy || !title.trim()} onClick={save}>{busy ? 'Roadmap ban raha hai…' : 'Card banao'}</button>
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
        {card.progress.done} ho gaye, {remaining} baqi{card.status === 'done' ? ' — mukammal!' : ''}{card.notes ? `. ${card.notes}` : ''}
      </p>
      <div className="prog"><i style={{ width: `${card.progress.percent}%` }} /></div>
      {card.steps.length === 0 && <div className="empty"><b>Roadmap khaali hai</b>Neeche steps add karo ya roadmap banwao.</div>}
      <ol className="road" aria-label="Roadmap">
        {card.steps.map((s) => {
          const here = s.id === nextStep;
          return (
            <li key={s.id} className={`${s.done ? 'done' : ''} ${here ? 'here' : ''}`}>
              <button className={`check ${s.done ? 'on' : ''}`} aria-pressed={s.done} aria-label={`${s.title} ${s.done ? 'done hai' : 'done karo'}`}
                onClick={() => act(() => api.setStep(card.id, s.id, !s.done))}><IconCheck /></button>
              <span className="st">{s.title}{here && <span className="here-tag">Aaj</span>}</span>
              <button className="x" aria-label={`${s.title} hatao`} onClick={() => act(() => api.deleteStep(card.id, s.id))}><IconX size={16} /></button>
            </li>
          );
        })}
      </ol>
      <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
        <input className="input" value={step} onChange={(e) => setStep(e.target.value)} placeholder="Naya step"
          onKeyDown={(e) => { if (e.key === 'Enter' && step.trim()) { act(() => api.addStep(card.id, step.trim())); setStep(''); } }} />
        <button className="btn" disabled={!step.trim() || busy} aria-label="Step add karo" onClick={() => { act(() => api.addStep(card.id, step.trim())); setStep(''); }}><IconPlus size={20} /></button>
      </div>
      <div className="row-btns" style={{ marginTop: 18 }}>
        <button className="btn" disabled={busy} onClick={() => {
          if (card.steps.length && !window.confirm('Purane steps hata kar naya roadmap banayein?')) return;
          act(() => api.roadmap(card.id, true), 'Naya roadmap ban gaya');
        }}>Roadmap dobara banao</button>
        <button className="btn ghost" disabled={busy} onClick={() => act(() => api.patchCard(card.id, { status: card.status === 'paused' ? 'active' : 'paused' }))}>
          {card.status === 'paused' ? 'Dobara shuru' : 'Roko'}</button>
        <button className="btn ghost" style={{ color: 'var(--brick)' }} disabled={busy} onClick={() => {
          if (window.confirm(`"${card.title}" card delete karein?`)) act(() => api.deleteCard(card.id), 'Card delete ho gaya').then(onClose);
        }}>Delete</button>
      </div>
    </Sheet>
  );
}
