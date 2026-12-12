import { useEffect, useState } from 'react';
import { api, Card, Place, Task } from '../api';
import { dayLabel, deadlineLabel, duration, isoHHMM, nowPK } from '../time';
import { Sheet } from './Sheet';
import { useToast } from './toast';

const LENGTHS = [15, 30, 45, 60, 90, 120, 180];
const PLACES: { id: Place; label: string }[] = [
  { id: 'anywhere', label: 'Anywhere' }, { id: 'home', label: 'At home' }, { id: 'office', label: 'At the office' },
];

/** Add or edit a task. Always asks when it happens and roughly how long it will take; a deadline is
 *  a separate thing — the day it must be finished, not the day you sit down to do it. */
export function TaskSheet({ task, date, time, onClose, onSaved }: {
  task?: Task; date?: string; time?: string; onClose: () => void; onSaved: () => void;
}) {
  const due = task?.due ?? null;
  const [title, setTitle] = useState(task?.title ?? '');
  const [day, setDay] = useState(due ? due.slice(0, 10) : date ?? nowPK().date);
  const [at, setAt] = useState(due ? isoHHMM(due) : time ?? '');
  const [anytime, setAnytime] = useState(!!task && !due);
  const [mins, setMins] = useState<number | null>(task ? task.duration_minutes : null);
  const [custom, setCustom] = useState(task && !LENGTHS.includes(task.duration_minutes) ? String(task.duration_minutes) : '');
  const [high, setHigh] = useState(task?.priority === 'high');
  const [deadline, setDeadline] = useState(task?.deadline ? task.deadline.slice(0, 10) : '');
  const [place, setPlace] = useState<Place>(task?.place ?? 'anywhere');
  const [cardId, setCardId] = useState(task?.card_id ?? '');
  const [cards, setCards] = useState<Card[]>([]);
  useEffect(() => { api.learning().then((r) => setCards(r.cards.filter((c) => c.status !== 'done'))).catch(() => {}); }, []);
  const [notes, setNotes] = useState(task?.notes ?? '');
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  const length = custom ? Number(custom) : mins;
  const missing = !title.trim() ? 'what it is' : !anytime && !at ? 'a time' : !length || length < 5 ? 'how long it takes' : null;

  const save = async () => {
    if (missing || busy) return;
    setBusy(true);
    const body = {
      title: title.trim(), duration_minutes: Math.min(720, Math.round(length!)),
      priority: high ? 'high' : 'normal', notes: notes.trim(), place, card_id: cardId || null,
    };
    try {
      if (task) {
        const dl = deadline ? { deadline: `${deadline} 23:59` } : { no_deadline: true };
        await api.patchTask(task.id, anytime ? { ...body, ...dl, anytime: true } : { ...body, ...dl, when: `${day} ${at}` });
      } else {
        await api.addTask({ ...body, when: anytime ? null : `${day} ${at}`, deadline: deadline ? `${deadline} 23:59` : null });
      }
      toast(task ? 'Saved' : 'Task added');
      onSaved();
    } catch (e) { toast((e as Error).message); setBusy(false); }
  };
  const remove = async () => {
    if (!task || !window.confirm(`Delete "${task.title}"?`)) return;
    try { await api.deleteTask(task.id); toast('Deleted'); onSaved(); } catch (e) { toast((e as Error).message); }
  };

  return (
    <Sheet title={task ? 'Edit task' : 'New task'} onClose={onClose}
      footer={
        <div className="sheet-actions">
          {task && <button className="btn ghost danger" onClick={remove}>Delete</button>}
          <button className="btn primary grow" disabled={!!missing || busy} onClick={save}>{task ? 'Save changes' : 'Add task'}</button>
        </div>
      }>
      <label className="field"><span>What do you want to do?</span>
        <input className="input" autoFocus={!task} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. React course, module 3" maxLength={200} />
      </label>

      <div className="field"><span>When will you do it?</span>
        <div className="row2">
          <input className="input" type="date" aria-label="Date" value={day} disabled={anytime} onChange={(e) => setDay(e.target.value)} />
          <input className="input" type="time" aria-label="Time" value={at} disabled={anytime} onChange={(e) => setAt(e.target.value)} />
        </div>
        <label className="switch small"><span>Anytime (no fixed time)</span>
          <input type="checkbox" checked={anytime} onChange={(e) => setAnytime(e.target.checked)} />
        </label>
      </div>

      <div className="field"><span>About how long will it take?</span>
        <div className="chips" role="group" aria-label="Estimated time">
          {LENGTHS.map((m) => (
            <button key={m} className="chip" aria-pressed={!custom && mins === m} onClick={() => { setMins(m); setCustom(''); }}>{duration(m)}</button>
          ))}
          <input className="input chip-input" type="number" min={5} max={720} inputMode="numeric" placeholder="Other (min)"
            aria-label="Other length in minutes" value={custom} onChange={(e) => setCustom(e.target.value)} />
        </div>
      </div>

      <div className="field"><span>Is there a deadline?</span>
        <input className="input" type="date" aria-label="Deadline" value={deadline} min={nowPK().date} onChange={(e) => setDeadline(e.target.value)} />
        {deadline && (
          <p className="muted small-note">
            {deadlineLabel(deadline)}. {anytime || !at ? 'Pick a day above so Jarvis can remind you then.'
              : `You'll do it ${dayLabel(day)}; Jarvis reminds you then, the evening before, and every day after until it's ticked.`}
          </p>
        )}
      </div>

      <div className="field"><span>Where can you do it?</span>
        <div className="chips" role="group" aria-label="Place">
          {PLACES.map((p) => <button key={p.id} className="chip" aria-pressed={place === p.id} onClick={() => setPlace(p.id)}>{p.label}</button>)}
        </div>
      </div>

      {cards.length > 0 && (
        <label className="field"><span>Part of a project or topic (optional)</span>
          <select className="input" value={cardId} onChange={(e) => setCardId(e.target.value)}>
            <option value="">Not linked</option>
            {cards.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
          </select>
        </label>
      )}

      <label className="switch"><span>High priority</span>
        <input type="checkbox" checked={high} onChange={(e) => setHigh(e.target.checked)} />
      </label>
      <label className="field"><span>Notes (optional)</span>
        <input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Anything to remember" />
      </label>
      {missing && title.trim() && <p className="muted small-note">Add {missing} to save.</p>}
    </Sheet>
  );
}
