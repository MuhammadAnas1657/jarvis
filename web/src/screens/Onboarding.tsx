import { useState } from 'react';
import { api, OnboardingIn, ThemeName } from '../api';
import { applyTheme, THEMES } from '../theme';
import { IconPlus, IconX } from '../ui/icons';
import { WEEKDAYS } from '../time';

type BlockDraft = { days: string[]; title: string; start: string; end: string; category: string };

const OCCUPATIONS = ['Student', 'Job', 'Student + job', 'Business', 'Freelance', 'Kuch aur'];
const PRESETS: BlockDraft[] = [
  { title: 'University', days: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'], start: '08:00', end: '14:00', category: 'university' },
  { title: 'Office', days: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'], start: '09:00', end: '17:00', category: 'office' },
  { title: 'Gym', days: ['Monday', 'Wednesday', 'Friday'], start: '19:00', end: '20:00', category: 'health' },
  { title: 'Quran / ibadat', days: [...WEEKDAYS], start: '06:00', end: '06:30', category: 'personal' },
];
const STEPS = ['Aap', 'Din', 'Routine', 'Goals', 'Rang'];

function Tokens({ items, onRemove }: { items: string[]; onRemove: (i: number) => void }) {
  return (
    <div className="tokens">
      {items.map((t, i) => (
        <span className="token" key={`${t}${i}`}>{t}<button aria-label={`${t} hatao`} onClick={() => onRemove(i)}><IconX size={14} /></button></span>
      ))}
    </div>
  );
}

function AddList({ label, placeholder, items, setItems, max = 8 }: { label: string; placeholder: string; items: string[]; setItems: (x: string[]) => void; max?: number }) {
  const [v, setV] = useState('');
  const add = () => { const t = v.trim(); if (t && items.length < max) { setItems([...items, t]); setV(''); } };
  return (
    <div className="field">
      <span style={{ display: 'block', fontSize: 14, color: 'var(--moss)', marginBottom: 6, fontWeight: 700 }}>{label}</span>
      <div style={{ display: 'flex', gap: 8 }}>
        <input className="input" value={v} onChange={(e) => setV(e.target.value)} placeholder={placeholder}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} />
        <button className="btn" onClick={add} disabled={!v.trim()} aria-label="Add"><IconPlus size={20} /></button>
      </div>
      <Tokens items={items} onRemove={(i) => setItems(items.filter((_, j) => j !== i))} />
    </div>
  );
}

export function Onboarding({ initialName, onDone }: { initialName: string; onDone: () => void }) {
  const [step, setStep] = useState(0);
  const [f, setF] = useState<OnboardingIn>({
    name: initialName, occupation: '', city: '', wake_time: '06:00', sleep_time: '23:00', blocks: [],
    goals: [], learning: [], learning_minutes: 45, learning_time: '21:00', theme: 'sage',
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const set = <K extends keyof OnboardingIn>(k: K, v: OnboardingIn[K]) => setF((x) => ({ ...x, [k]: v }));

  const setBlock = (i: number, patch: Partial<BlockDraft>) => set('blocks', f.blocks.map((b, j) => (j === i ? { ...b, ...patch } : b)));
  const blocksValid = f.blocks.every((b) => b.title.trim() && b.days.length && b.end > b.start);
  const canNext = [f.name.trim().length > 0, f.sleep_time !== f.wake_time, blocksValid, true, true][step];

  const finish = async () => {
    setBusy(true); setErr(null);
    try { await api.onboarding(f); onDone(); } catch (e) { setErr((e as Error).message); setBusy(false); }
  };

  return (
    <main className="onb">
      <div className="onb-steps" aria-label={`Step ${step + 1} of ${STEPS.length}`}>
        {STEPS.map((s, i) => <span key={s} className={i <= step ? 'on' : ''} />)}
      </div>

      {step === 0 && (
        <>
          <h1 className="display">Pehle thora apne baare mein</h1>
          <p className="sub">Is se Jarvis aap ke hisaab se baat karega.</p>
          <label className="field"><span>Naam</span><input className="input" value={f.name} onChange={(e) => set('name', e.target.value)} /></label>
          <div className="field"><span style={{ display: 'block', fontSize: 14, color: 'var(--moss)', marginBottom: 6, fontWeight: 700 }}>Aap kya karte hain?</span>
            <div className="chips-pick">
              {OCCUPATIONS.map((o) => <button key={o} className="chip" aria-pressed={f.occupation === o} onClick={() => set('occupation', o)}>{o}</button>)}
            </div>
          </div>
          <label className="field"><span>Sheher (optional)</span><input className="input" value={f.city} onChange={(e) => set('city', e.target.value)} placeholder="Jaise: Karachi" /></label>
        </>
      )}

      {step === 1 && (
        <>
          <h1 className="display">Aap ka din kab shuru aur khatam hota hai?</h1>
          <p className="sub">Subah ka plan jaagne ke waqt aayega, aur raat ka audit sone se aadha ghanta pehle.</p>
          <div className="row2">
            <label className="field"><span>Jaagna</span><input className="input" type="time" value={f.wake_time} onChange={(e) => set('wake_time', e.target.value)} /></label>
            <label className="field"><span>Sona</span><input className="input" type="time" value={f.sleep_time} onChange={(e) => set('sleep_time', e.target.value)} /></label>
          </div>
        </>
      )}

      {step === 2 && (
        <>
          <h1 className="display">Hafte ki fixed routine</h1>
          <p className="sub">Jo cheezein har hafte same waqt hoti hain. Baad mein bhi badal sakte hain.</p>
          <div className="chips-pick" style={{ marginBottom: 16 }}>
            {PRESETS.map((p) => (
              <button key={p.title} className="chip" onClick={() => set('blocks', [...f.blocks, { ...p, days: [...p.days] }])}><IconPlus size={14} /> {p.title}</button>
            ))}
            <button className="chip" onClick={() => set('blocks', [...f.blocks, { title: '', days: [], start: '18:00', end: '19:00', category: 'personal' }])}><IconPlus size={14} /> Apna block</button>
          </div>
          {f.blocks.length === 0 && <div className="empty"><b>Abhi koi block nahi</b>Upar se add karo, ya agla step dabao aur baad mein banao.</div>}
          {f.blocks.map((b, i) => (
            <div className="onb-block" key={i}>
              <div className="top">
                <input className="input" value={b.title} placeholder="Naam" onChange={(e) => setBlock(i, { title: e.target.value })} />
                <button className="iconbtn" aria-label="Block hatao" onClick={() => set('blocks', f.blocks.filter((_, j) => j !== i))}><IconX size={18} /></button>
              </div>
              <div className="dpills daypills" role="group" aria-label="Din">
                {WEEKDAYS.map((d) => (
                  <button key={d} className="daypill" aria-pressed={b.days.includes(d)}
                    onClick={() => setBlock(i, { days: b.days.includes(d) ? b.days.filter((x) => x !== d) : [...b.days, d] })}>{d.slice(0, 2)}</button>
                ))}
              </div>
              <div className="row2">
                <input className="input" type="time" aria-label="Shuru" value={b.start} onChange={(e) => setBlock(i, { start: e.target.value })} />
                <input className="input" type="time" aria-label="Khatam" value={b.end} onChange={(e) => setBlock(i, { end: e.target.value })} />
              </div>
              {b.end <= b.start && <p className="alert-line" style={{ margin: '8px 0 0' }}>Khatam ka waqt shuru ke baad hona chahiye.</p>}
            </div>
          ))}
        </>
      )}

      {step === 3 && (
        <>
          <h1 className="display">Goals aur seekhna</h1>
          <p className="sub">Jarvis inhein yaad rakhega. Seekhne wale topics learning cards ban jayenge, har ek ka roadmap ke saath.</p>
          <AddList label="Is saal ke bare goals" placeholder="Jaise: FYP time par khatam" items={f.goals} setItems={(x) => set('goals', x)} max={5} />
          <AddList label="Kya seekhna hai?" placeholder="Jaise: React, SQL, public speaking" items={f.learning} setItems={(x) => set('learning', x)} />
          <div className="row2">
            <label className="field"><span>Roz kitne minute</span><input className="input" type="number" min={10} max={240} value={f.learning_minutes} onChange={(e) => set('learning_minutes', Number(e.target.value))} /></label>
            <label className="field"><span>Kis waqt</span><input className="input" type="time" value={f.learning_time} onChange={(e) => set('learning_time', e.target.value)} /></label>
          </div>
        </>
      )}

      {step === 4 && (
        <>
          <h1 className="display">Apna rang chuno</h1>
          <p className="sub">Settings mein kabhi bhi badal sakte hain.</p>
          <div className="swatches">
            {THEMES.map((t) => (
              <button key={t.id} className="swatch" aria-pressed={f.theme === t.id} onClick={() => { set('theme', t.id as ThemeName); applyTheme(t.id); }}>
                <div className="sw-top" style={{ background: t.bg }}>
                  <i style={{ height: 40, background: t.accent }} /><i style={{ height: 26, background: t.done }} /><i style={{ height: 34, background: t.ink }} />
                </div>
                <div className="sw-name">{t.label}<div className="muted" style={{ fontWeight: 400, fontSize: 13 }}>{t.note}</div></div>
              </button>
            ))}
          </div>
        </>
      )}

      {err && <div className="banner error" role="alert">{err}</div>}
      <div className="onb-nav">
        {step > 0 && <button className="btn" onClick={() => setStep(step - 1)} disabled={busy}>Pichla</button>}
        {step < STEPS.length - 1
          ? <button className="btn primary" disabled={!canNext} onClick={() => setStep(step + 1)}>Agla</button>
          : <button className="btn primary" disabled={busy} onClick={finish}>{busy ? 'Save ho raha hai…' : 'Shuru karo'}</button>}
      </div>
    </main>
  );
}
