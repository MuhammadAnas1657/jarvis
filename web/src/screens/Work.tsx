import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, Card, CardKind, LearningState, Place, Suggestion } from '../api';
import { Sheet } from '../ui/Sheet';
import { IconBook, IconCheck, IconDown, IconPlus, IconSpark, IconUp, IconX } from '../ui/icons';
import { useToast } from '../ui/toast';
import { dayLabel, deadlineLabel, duration, nowPK, WEEKDAYS } from '../time';

const LEVELS: { id: Card['level']; label: string }[] = [
  { id: 'beginner', label: 'Beginner' }, { id: 'intermediate', label: 'Intermediate' }, { id: 'advanced', label: 'Advanced' },
];
const PLACES: { id: Place; label: string }[] = [
  { id: 'anywhere', label: 'Anywhere' }, { id: 'home', label: 'At home' }, { id: 'office', label: 'At the office' },
];
type Filter = 'all' | 'project' | 'learning' | 'saved';
const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'All' }, { id: 'project', label: 'Projects' }, { id: 'learning', label: 'Learning' }, { id: 'saved', label: 'Saved' },
];

export function Work({ refreshKey, onChanged }: { refreshKey: number; onChanged: () => void }) {
  const [st, setSt] = useState<LearningState | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState<CardKind | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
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
      toast(r.by === 'ai' ? 'Put in a sensible order' : 'Ordered by level (add a Groq key for AI ordering)');
      await load(); onChanged();
    } catch (e) { toast((e as Error).message); } finally { setBusy(false); }
  };

  const move = async (id: string, dir: -1 | 1) => {
    if (!st) return;
    const ids = st.cards.map((c) => c.id);
    const i = ids.indexOf(id), j = i + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    try { setSt({ ...st, cards: (await api.reorder(ids)).cards }); onChanged(); } catch (e) { toast((e as Error).message); }
  };

  const shown = useMemo(() => (st?.cards ?? []).filter((c) => (
    filter === 'all' ? true : filter === 'saved' ? !c.scheduled : c.kind === filter && c.scheduled
  )), [st, filter]);
  const saved = (st?.cards ?? []).filter((c) => !c.scheduled).length;
  const card = st?.cards.find((c) => c.id === open) ?? null;

  return (
    <main className="screen">
      <header className="head">
        <div>
          <h1 className="display h-day">Work</h1>
          <p className="h-sub">Your projects and what you're learning, broken into steps with a day each.</p>
        </div>
      </header>
      {err && <div className="banner error" role="alert"><span className="grow">{err}</span><button className="btn" onClick={load}>Retry</button></div>}

      {st && (
        <div className="stat-line">
          <div><b className="num">{st.cards.filter((c) => c.kind === 'project' && c.status !== 'done').length}</b>projects</div>
          <div><b className="num">{st.week.steps_done}</b>steps this week</div>
          <div><b className="num">{saved}</b>saved for later</div>
        </div>
      )}

      <div className="row-btns" style={{ marginTop: 22 }}>
        <button className="btn primary" onClick={() => setAdding('project')}><IconPlus size={18} /> New project</button>
        <button className="btn" onClick={() => setAdding('learning')}><IconBook size={18} /> Learn something</button>
        <button className="btn" disabled={busy || !st || st.cards.length < 2} onClick={arrange}>{busy ? 'Thinking…' : <><IconSpark /> Order them</>}</button>
      </div>

      <div className="chips" role="group" aria-label="Filter" style={{ marginTop: 16 }}>
        {FILTERS.map((f) => <button key={f.id} className="chip" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>{f.label}</button>)}
      </div>

      {st && shown.length === 0 && (
        <div className="empty">
          <b>{filter === 'saved' ? 'Nothing saved for later' : 'Nothing here yet'}</b>
          Add a project you're working on, or a topic you want to learn. Write the parts you already know about —
          Jarvis adds the steps you're missing, estimates each one and gives it a day.
        </div>
      )}

      <div style={{ marginTop: 10 }}>
        {shown.map((c, i) => (
          <div key={c.id} className="wc-row">
            <button className={`lc ${c.status === 'done' ? 'done' : ''}`} onClick={() => setOpen(c.id)}>
              <span className="n">{c.status === 'done' ? '✓' : i + 1}</span>
              <span className="grow">
                <span className="t" style={{ display: 'block' }}>
                  <span className={`kind-tag ${c.kind}`}>{c.kind === 'project' ? 'Project' : 'Learning'}</span>{c.title}
                </span>
                <span className="r" style={{ display: 'block' }}>
                  {!c.scheduled ? 'Saved for later — no days yet'
                    : c.progress.last_day ? `${c.progress.done}/${c.progress.total} steps · finishes ${dayLabel(c.progress.last_day)}`
                      : `${c.progress.done}/${c.progress.total} steps`}
                  {c.deadline ? ` · ${deadlineLabel(c.deadline)}` : ''}
                </span>
                <span className="prog" style={{ display: 'block' }}><i style={{ width: `${c.progress.percent}%` }} /></span>
              </span>
            </button>
            <div className="wc-move">
              <button className="fact-x" aria-label={`Move ${c.title} up`} disabled={i === 0} onClick={() => move(c.id, -1)}><IconUp /></button>
              <button className="fact-x" aria-label={`Move ${c.title} down`} disabled={i === shown.length - 1} onClick={() => move(c.id, 1)}><IconDown /></button>
            </div>
          </div>
        ))}
      </div>

      {adding && <AddCard kind={adding} onClose={() => setAdding(null)} onSaved={(id) => { setAdding(null); load().then(() => setOpen(id)); onChanged(); }} />}
      {card && <Roadmap card={card} nextStep={st?.next?.card_id === card.id ? st.next.step_id : null}
        onClose={() => setOpen(null)} onChanged={() => { load(); onChanged(); }} />}
    </main>
  );
}

/** Topic in, plan out: your own sub-topics are kept, Jarvis adds the rest with an estimate each. */
function AddCard({ kind, onClose, onSaved }: { kind: CardKind; onClose: () => void; onSaved: (id: string) => void }) {
  const isProject = kind === 'project';
  const [title, setTitle] = useState('');
  const [mine, setMine] = useState('');
  const [notes, setNotes] = useState('');
  const [level, setLevel] = useState<Card['level']>('beginner');
  const [place, setPlace] = useState<Place>('anywhere');
  const [deadline, setDeadline] = useState('');
  const [minutes, setMinutes] = useState(isProject ? 60 : 45);
  const [days, setDays] = useState<string[]>(WEEKDAYS);
  const [later, setLater] = useState(false);
  const [sug, setSug] = useState<Suggestion | null>(null);
  const [busy, setBusy] = useState<'' | 'suggest' | 'save'>('');
  const toast = useToast();

  const myList = mine.split('\n').map((x) => x.trim()).filter(Boolean);
  const suggest = async () => {
    setBusy('suggest');
    try {
      const r = await api.suggestSteps({ title: title.trim(), kind, level, notes, steps: myList });
      setSug(r);
      if (r.by !== 'ai') toast('Starter steps added — add a Groq key for suggestions made for this topic');
    } catch (e) { toast((e as Error).message); } finally { setBusy(''); }
  };
  const drop = (i: number) => setSug((s) => s && { ...s, steps: s.steps.filter((_, j) => j !== i) });

  const save = async () => {
    setBusy('save');
    try {
      const r = await api.addCard({
        title: title.trim(), notes, level, kind, place, scheduled: !later,
        deadline: deadline || null, plan: { minutes_per_day: minutes, days },
        steps: sug ? sug.steps : myList,
        auto_roadmap: !sug,   // already previewed? then keep exactly what is on screen
      });
      const last = r.card.progress.last_day;
      toast(later ? 'Saved for later' : last ? `Planned — last step ${dayLabel(last)}` : 'Created');
      onSaved(r.card.id);
    } catch (e) { toast((e as Error).message); setBusy(''); }
  };

  const total = sug?.steps.reduce((a, s) => a + s.minutes, 0) ?? 0;
  return (
    <Sheet title={isProject ? 'New project' : 'Learn something new'} onClose={onClose}
      footer={<div className="sheet-actions">
        <button className="btn primary grow" disabled={!title.trim() || busy !== ''} onClick={save}>
          {busy === 'save' ? 'Planning…' : later ? 'Save for later' : sug ? 'Add these steps' : 'Create and plan'}
        </button>
      </div>}>
      <label className="field"><span>{isProject ? 'What is the project?' : 'What do you want to learn?'}</span>
        <input className="input" autoFocus value={title} onChange={(e) => { setTitle(e.target.value); setSug(null); }}
          placeholder={isProject ? 'e.g. Client dashboard' : 'e.g. React hooks'} maxLength={120} />
      </label>
      <label className="field"><span>The parts you already know about (one per line, optional)</span>
        <textarea className="textarea" value={mine} onChange={(e) => { setMine(e.target.value); setSug(null); }}
          placeholder={isProject ? 'Set up the repo\nBuild the login page' : 'useState and useEffect\nCustom hooks'} />
      </label>

      <button className="btn wide" disabled={!title.trim() || busy !== ''} onClick={suggest}>
        {busy === 'suggest' ? 'Thinking…' : <><IconSpark /> {sug ? 'Suggest again' : 'Suggest the steps'}</>}
      </button>

      {sug && (
        <div className="sug">
          <div className="sug-head">
            <b>{sug.steps.length} steps · {duration(total)} in total</b>
            {sug.note && <span className="muted">{sug.note}</span>}
          </div>
          <ol className="road">
            {sug.steps.map((s, i) => (
              <li key={`${s.title}-${i}`}>
                <span className="st">{s.title}
                  <span className="step-meta">{duration(s.minutes)}{s.mine ? '' : ' · suggested'}</span>
                </span>
                <button className="x" aria-label={`Remove ${s.title}`} onClick={() => drop(i)}><IconX size={16} /></button>
              </li>
            ))}
          </ol>
        </div>
      )}

      <label className="switch"><span>Just save it, I'll pick the days later</span>
        <input type="checkbox" checked={later} onChange={(e) => setLater(e.target.checked)} />
      </label>

      {!later && (
        <>
          <div className="row2">
            <label className="field"><span>Time per day</span>
              <select className="input" value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
                {[30, 45, 60, 90, 120, 180].map((m) => <option key={m} value={m}>{duration(m)}</option>)}
              </select>
            </label>
            <label className="field"><span>Finish by (optional)</span>
              <input className="input" type="date" value={deadline} min={nowPK().date} onChange={(e) => setDeadline(e.target.value)} />
            </label>
          </div>
          <div className="field"><span>Days you'll work on it</span>
            <div className="dpills daypills" role="group" aria-label="Days">
              {WEEKDAYS.map((d) => (
                <button key={d} className="daypill" aria-pressed={days.includes(d)}
                  onClick={() => setDays(days.includes(d) ? days.filter((x) => x !== d) : [...days, d])}>{d.slice(0, 2)}</button>
              ))}
            </div>
          </div>
        </>
      )}

      {!isProject && (
        <div className="field"><span>Your level</span>
          <div className="chips">{LEVELS.map((l) => <button key={l.id} className="chip" aria-pressed={level === l.id} onClick={() => setLevel(l.id)}>{l.label}</button>)}</div>
        </div>
      )}
      <div className="field"><span>Where can you do this?</span>
        <div className="chips">{PLACES.map((p) => <button key={p.id} className="chip" aria-pressed={place === p.id} onClick={() => setPlace(p.id)}>{p.label}</button>)}</div>
      </div>
      <label className="field"><span>Notes or links (optional)</span>
        <textarea className="textarea" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Which course, how far, and why" />
      </label>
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
  const remaining = card.steps.filter((s) => !s.done);
  const schedule = async () => {
    setBusy(true);
    try {
      const r = await api.scheduleCard(card.id);
      toast(r.late ? `Planned, but it runs past the deadline (${dayLabel(r.last_day)})`
        : r.squeezed ? `Planned — ${duration(r.minutes_per_day ?? 0)} a day to make the deadline`
          : `Planned — last step ${dayLabel(r.last_day)}`);
      onChanged();
    } catch (e) { toast((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <Sheet title={card.title} onClose={onClose}>
      <p className="muted" style={{ marginTop: 0 }}>
        <span className={`kind-tag ${card.kind}`}>{card.kind === 'project' ? 'Project' : 'Learning'}</span>
        {card.progress.done} done, {remaining.length} to go
        {remaining.length ? ` · ${duration(card.progress.minutes_left)} left` : ''}
        {card.deadline ? ` · ${deadlineLabel(card.deadline)}` : ''}
        {card.notes ? `. ${card.notes}` : ''}
      </p>
      <div className="prog"><i style={{ width: `${card.progress.percent}%` }} /></div>

      {!card.scheduled && (
        <div className="banner"><span className="grow">Saved for later — no days yet.</span>
          <button className="btn primary" disabled={busy} onClick={schedule}>Put it on my days</button></div>
      )}

      {card.steps.length === 0 && <div className="empty"><b>No steps yet</b>Add them below, or let Jarvis suggest them.</div>}
      <ol className="road" aria-label="Steps">
        {card.steps.map((s) => {
          const here = s.id === nextStep;
          return (
            <li key={s.id} className={`${s.done ? 'done' : ''} ${here ? 'here' : ''}`}>
              <button className={`check ${s.done ? 'on' : ''}`} aria-pressed={s.done} aria-label={`${s.title}: ${s.done ? 'done, tap to undo' : 'mark done'}`}
                onClick={() => act(() => api.setStep(card.id, s.id, !s.done))}><IconCheck /></button>
              <span className="st">{s.title}{here && <span className="here-tag">Now</span>}
                <span className="step-meta">
                  {s.day ? dayLabel(s.day) : 'No day yet'} · {duration(s.minutes)}{s.mine === false ? ' · suggested' : ''}
                </span>
              </span>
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
        {card.scheduled && remaining.length > 0 && <button className="btn" disabled={busy} onClick={schedule}>Re-plan the days</button>}
        <button className="btn" disabled={busy} onClick={() => {
          if (card.steps.length && !window.confirm('Replace the steps with a fresh suggestion?')) return;
          act(() => api.roadmap(card.id, true), 'New steps suggested');
        }}>Suggest again</button>
        <button className="btn ghost" disabled={busy} onClick={() => act(() => api.patchCard(card.id, { status: card.status === 'paused' ? 'active' : 'paused' }))}>
          {card.status === 'paused' ? 'Resume' : 'Pause'}</button>
        <button className="btn ghost danger" disabled={busy} onClick={() => {
          if (window.confirm(`Delete "${card.title}"?`)) act(() => api.deleteCard(card.id), 'Deleted').then(onClose);
        }}>Delete</button>
      </div>
    </Sheet>
  );
}
