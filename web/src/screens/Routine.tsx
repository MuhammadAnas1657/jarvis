import { useCallback, useEffect, useState } from 'react';
import { api, Block, Place } from '../api';
import { Sheet } from '../ui/Sheet';
import { IconPlus } from '../ui/icons';
import { useToast } from '../ui/toast';
import { ampm, duration, fmt, nowPK, skyAt, toMin, WEEKDAYS } from '../time';

const PLACES: { id: Place; label: string }[] = [
  { id: 'anywhere', label: 'Anywhere' }, { id: 'home', label: 'At home' }, { id: 'office', label: 'At the office' },
];

const todayName = () => WEEKDAYS[(new Date(`${nowPK().date}T12:00:00+05:00`).getUTCDay() + 6) % 7];

export function Routine({ refreshKey, onChanged }: { refreshKey: number; onChanged: () => void }) {
  const [blocks, setBlocks] = useState<Block[] | null>(null);
  const [day, setDay] = useState(todayName());
  const [edit, setEdit] = useState<Partial<Block> | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    try { setBlocks((await api.routine()).routine); setErr(null); } catch (e) { setErr((e as Error).message); }
  }, []);
  useEffect(() => { load(); }, [load, refreshKey]);

  const shown = (blocks ?? []).filter((b) => b.day === day || b.day === 'Daily').sort((a, b) => a.start.localeCompare(b.start));
  const busyMin = shown.reduce((s, b) => s + toMin(b.end) - toMin(b.start), 0);

  return (
    <main className="screen">
      <header className="head">
        <div>
          <h1 className="display h-day">Routine</h1>
          <p className="h-sub">Your fixed weekly structure. Jarvis reminds you based on it.</p>
        </div>
      </header>

      <div className="daypills" role="group" aria-label="Choose a day" style={{ marginTop: 22 }}>
        {WEEKDAYS.map((d) => (
          <button key={d} className={`daypill ${d === todayName() ? 'today' : ''}`} aria-pressed={d === day} onClick={() => setDay(d)}>{d.slice(0, 3)}</button>
        ))}
      </div>

      {err && <div className="banner error" role="alert"><span className="grow">{err}</span><button className="btn" onClick={load}>Retry</button></div>}

      <h2 className="h-section">{day}{shown.length > 0 && <span className="muted" style={{ fontWeight: 400, fontSize: 16 }}> · {duration(busyMin)} planned</span>}</h2>
      {blocks && shown.length === 0 && <div className="empty"><b>No blocks on this day</b>Add one below, or tell Jarvis "gym every Monday at 8".</div>}
      <ul className="list">
        {shown.map((b) => {
          const [c1] = skyAt(toMin(b.start));
          return (
            <li key={b.id}>
              <span style={{ width: 8, alignSelf: 'stretch', borderRadius: 4, background: `linear-gradient(${c1}, ${skyAt(toMin(b.end))[0]})` }} />
              <button className="blk" onClick={() => setEdit(b)} style={{ flex: 1 }}>
                <span className="body">
                  <span className="blk-title" style={{ display: 'block' }}>{b.title}</span>
                  <span className="blk-meta">{fmt(b.start)} {ampm(b.start)} – {fmt(b.end)} {ampm(b.end)}{b.day === 'Daily' ? ' · daily' : ''}{b.place && b.place !== 'anywhere' ? ` · ${b.place}` : ''}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <button className="btn wide" style={{ marginTop: 18 }} onClick={() => setEdit({ day, title: '', start: '20:00', end: '21:00', category: 'personal', place: 'anywhere' })}>
        <IconPlus size={20} /> Add block
      </button>

      {edit && <BlockEditor initial={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); onChanged(); }} />}
    </main>
  );
}

function BlockEditor({ initial, onClose, onSaved }: { initial: Partial<Block>; onClose: () => void; onSaved: () => void }) {
  const [b, setB] = useState(initial);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const isNew = !initial.id;
  const set = (k: keyof Block, v: string) => setB((x) => ({ ...x, [k]: v }));
  // `place` is one of three fixed values; the cast keeps the generic setter simple.
  const valid = !!b.title?.trim() && !!b.start && !!b.end && b.end > b.start;

  const save = async () => {
    setBusy(true);
    try {
      const body = { day: b.day!, title: b.title!.trim(), start: b.start!, end: b.end!,
                     category: b.category || 'personal', place: (b.place || 'anywhere') as Place };
      if (isNew) await api.addBlock(body); else await api.patchBlock(initial.id!, body);
      toast(isNew ? 'Block added' : 'Block updated');
      onSaved();
    } catch (e) { toast((e as Error).message); setBusy(false); }
  };
  const remove = async () => {
    if (!initial.id || !window.confirm(`Remove "${initial.title}" from your routine?`)) return;
    setBusy(true);
    try { await api.deleteBlock(initial.id); toast('Block removed'); onSaved(); } catch (e) { toast((e as Error).message); setBusy(false); }
  };

  return (
    <Sheet title={isNew ? 'New block' : 'Edit block'} onClose={onClose}>
      <label className="field"><span>Name</span>
        <input className="input" value={b.title ?? ''} onChange={(e) => set('title', e.target.value)} placeholder="e.g. Gym, Quran, Course study" autoFocus={isNew} />
      </label>
      <label className="field"><span>Day</span>
        <select className="input" value={b.day} onChange={(e) => set('day', e.target.value)}>
          {[...WEEKDAYS, 'Daily'].map((d) => <option key={d} value={d}>{d === 'Daily' ? 'Every day' : d}</option>)}
        </select>
      </label>
      <div className="row2">
        <label className="field"><span>Start</span><input className="input" type="time" value={b.start} onChange={(e) => set('start', e.target.value)} /></label>
        <label className="field"><span>End</span><input className="input" type="time" value={b.end} onChange={(e) => set('end', e.target.value)} /></label>
      </div>
      {b.end && b.start && b.end <= b.start && <p className="alert-line" style={{ marginTop: -6 }}>End time must be after the start time.</p>}
      <div className="field"><span>Where are you during this block?</span>
        <div className="chips" role="group" aria-label="Place">
          {PLACES.map((p) => <button key={p.id} className="chip" aria-pressed={(b.place ?? 'anywhere') === p.id} onClick={() => set('place', p.id)}>{p.label}</button>)}
        </div>
        <p className="muted small-note">Jarvis shows the tasks you can actually do here, like office work during office hours.</p>
      </div>
      <button className="btn primary wide" disabled={busy || !valid} onClick={save}>{isNew ? 'Add' : 'Save'}</button>
      {!isNew && <button className="btn ghost wide" style={{ marginTop: 10, color: 'var(--brick)' }} disabled={busy} onClick={remove}>Remove from routine</button>}
    </Sheet>
  );
}
