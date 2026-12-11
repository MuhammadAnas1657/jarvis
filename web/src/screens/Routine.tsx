import { useCallback, useEffect, useState } from 'react';
import { api, Block } from '../api';
import { Sheet } from '../ui/Sheet';
import { IconPlus } from '../ui/icons';
import { useToast } from '../ui/toast';
import { ampm, duration, fmt, nowPK, skyAt, toMin, WEEKDAYS } from '../time';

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
          <p className="h-sub">Har hafte ka fixed dhancha. Jarvis isi hisaab se yaad dilata hai.</p>
        </div>
      </header>

      <div className="daypills" role="group" aria-label="Din chuno" style={{ marginTop: 22 }}>
        {WEEKDAYS.map((d) => (
          <button key={d} className={`daypill ${d === todayName() ? 'today' : ''}`} aria-pressed={d === day} onClick={() => setDay(d)}>{d.slice(0, 3)}</button>
        ))}
      </div>

      {err && <div className="banner error" role="alert"><span className="grow">{err}</span><button className="btn" onClick={load}>Dobara</button></div>}

      <h2 className="h-section">{day}{shown.length > 0 && <span className="muted" style={{ fontWeight: 400, fontSize: 16 }}> · {duration(busyMin)} busy</span>}</h2>
      {blocks && shown.length === 0 && <div className="empty"><b>Is din koi block nahi</b>Neeche se add karo, ya mic par bolo "har Monday 8 baje gym".</div>}
      <ul className="list">
        {shown.map((b) => {
          const [c1] = skyAt(toMin(b.start));
          return (
            <li key={b.id}>
              <span style={{ width: 8, alignSelf: 'stretch', borderRadius: 4, background: `linear-gradient(${c1}, ${skyAt(toMin(b.end))[0]})` }} />
              <button className="blk" onClick={() => setEdit(b)} style={{ flex: 1 }}>
                <span className="body">
                  <span className="blk-title" style={{ display: 'block' }}>{b.title}</span>
                  <span className="blk-meta">{fmt(b.start)} {ampm(b.start)} – {fmt(b.end)} {ampm(b.end)}{b.day === 'Daily' ? ' · roz' : ''}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <button className="btn wide" style={{ marginTop: 18 }} onClick={() => setEdit({ day, title: '', start: '20:00', end: '21:00', category: 'personal' })}>
        <IconPlus size={20} /> Block add karo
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
  const valid = !!b.title?.trim() && !!b.start && !!b.end && b.end > b.start;

  const save = async () => {
    setBusy(true);
    try {
      const body = { day: b.day!, title: b.title!.trim(), start: b.start!, end: b.end!, category: b.category || 'personal' };
      if (isNew) await api.addBlock(body); else await api.patchBlock(initial.id!, body);
      toast(isNew ? 'Block add ho gaya' : 'Block update ho gaya');
      onSaved();
    } catch (e) { toast((e as Error).message); setBusy(false); }
  };
  const remove = async () => {
    if (!initial.id || !window.confirm(`"${initial.title}" routine se hata dein?`)) return;
    setBusy(true);
    try { await api.deleteBlock(initial.id); toast('Block hata diya'); onSaved(); } catch (e) { toast((e as Error).message); setBusy(false); }
  };

  return (
    <Sheet title={isNew ? 'Naya block' : 'Block badlo'} onClose={onClose}>
      <label className="field"><span>Naam</span>
        <input className="input" value={b.title ?? ''} onChange={(e) => set('title', e.target.value)} placeholder="Jaise: Gym, Quran, Course study" autoFocus={isNew} />
      </label>
      <label className="field"><span>Din</span>
        <select className="input" value={b.day} onChange={(e) => set('day', e.target.value)}>
          {[...WEEKDAYS, 'Daily'].map((d) => <option key={d} value={d}>{d === 'Daily' ? 'Roz (har din)' : d}</option>)}
        </select>
      </label>
      <div className="row2">
        <label className="field"><span>Shuru</span><input className="input" type="time" value={b.start} onChange={(e) => set('start', e.target.value)} /></label>
        <label className="field"><span>Khatam</span><input className="input" type="time" value={b.end} onChange={(e) => set('end', e.target.value)} /></label>
      </div>
      {b.end && b.start && b.end <= b.start && <p className="alert-line" style={{ marginTop: -6 }}>Khatam ka waqt shuru ke baad hona chahiye.</p>}
      <button className="btn primary wide" disabled={busy || !valid} onClick={save}>{isNew ? 'Add karo' : 'Save karo'}</button>
      {!isNew && <button className="btn ghost wide" style={{ marginTop: 10, color: 'var(--brick)' }} disabled={busy} onClick={remove}>Routine se hatao</button>}
    </Sheet>
  );
}
