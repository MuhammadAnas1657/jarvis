import { useCallback, useEffect, useState } from 'react';
import { api, AuditDay, AuditSaved, AuditStatus } from '../api';
import { useToast } from '../ui/toast';
import { ampm, fmt, longDate } from '../time';

const OPTIONS: { s: AuditStatus; label: string }[] = [
  { s: 'done', label: 'Ho gaya' }, { s: 'partial', label: 'Aadha' }, { s: 'missed', label: 'Nahi hua' }, { s: 'tomorrow', label: 'Kal' },
];
const GROUPS: { kind: string; title: string }[] = [
  { kind: 'block', title: 'Routine' }, { kind: 'task', title: 'Tasks' }, { kind: 'learning', title: 'Seekhna' },
];
const keyOf = (kind: string, id: string) => `${kind}:${id}`;

export function Audit({ refreshKey, onChanged }: { refreshKey: number; onChanged: () => void }) {
  const [day, setDay] = useState<AuditDay | null>(null);
  const [ans, setAns] = useState<Record<string, AuditStatus>>({});
  const [learned, setLearned] = useState('');
  const [top, setTop] = useState('');
  const [mood, setMood] = useState<number | null>(null);
  const [result, setResult] = useState<(AuditSaved & { streak: number }) | null>(null);
  const [history, setHistory] = useState<AuditSaved[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const toast = useToast();

  const load = useCallback(async () => {
    try {
      const d = await api.audit();
      setDay(d);
      const init: Record<string, AuditStatus> = {};
      for (const it of d.items) if (it.status) init[keyOf(it.kind, it.id)] = it.status as AuditStatus;
      for (const it of d.saved?.items ?? []) init[keyOf(it.kind, it.id)] = it.status;
      setAns(init);
      setLearned(d.saved?.learned ?? '');
      setTop('');
      setMood(d.saved?.mood ?? null);
      setHistory((await api.audits()).audits);
      setErr(null);
    } catch (e) { setErr((e as Error).message); }
  }, []);
  useEffect(() => { load(); }, [load, refreshKey]);

  const answered = day ? day.items.filter((i) => ans[keyOf(i.kind, i.id)]).length : 0;

  const submit = async () => {
    if (!day) return;
    setBusy(true);
    try {
      const answers = day.items.filter((i) => ans[keyOf(i.kind, i.id)]).map((i) => ({ kind: i.kind, id: i.id, status: ans[keyOf(i.kind, i.id)] }));
      const r = await api.submitAudit({ date: day.date, answers, learned, tomorrow_top: top, mood });
      setResult(r);
      toast('Audit save ho gaya');
      onChanged();
      setHistory((await api.audits()).audits);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e) { toast((e as Error).message); } finally { setBusy(false); }
  };

  const last7 = [...history].slice(0, 7).reverse();
  const shown = result ?? (day?.saved ? { ...day.saved, streak: day.streak } : null);

  return (
    <main className="screen">
      <header className="head">
        <div>
          <h1 className="display h-day">Raat ka audit</h1>
          <p className="h-sub">{day ? `${day.weekday}, ${longDate(day.date)}` : '…'} · {day?.streak ? `${day.streak} din ki streak` : 'Aaj se streak shuru karo'}</p>
        </div>
      </header>
      {err && <div className="banner error" role="alert"><span className="grow">{err}</span><button className="btn" onClick={load}>Dobara</button></div>}

      {shown && (
        <section aria-live="polite" style={{ marginTop: 12 }}>
          <div className="score"><span className="v num">{shown.score}%</span><span className="muted">aaj ka score</span></div>
          <p className="muted" style={{ margin: 0 }}>
            {shown.counts.done} ho gaye, {shown.counts.partial} aadhe, {shown.counts.missed} nahi hue, {shown.counts.tomorrow} kal par.
            {result?.tomorrow_top && ` Kal ka sab se zaroori kaam subah 9 baje ki list mein daal diya.`}
          </p>
        </section>
      )}

      {day && day.items.length === 0 && !result && (
        <div className="empty"><b>Aaj audit ke liye kuch nahi</b>Na routine block tha na task. Neeche likh do aaj kya kiya aur kya seekha.</div>
      )}

      {day && GROUPS.map((g) => {
        const items = day.items.filter((i) => i.kind === g.kind);
        if (!items.length) return null;
        return (
          <section key={g.kind}>
            <h2 className="h-section">{g.title}</h2>
            {items.map((it) => {
              const k = keyOf(it.kind, it.id);
              return (
                <div className="au-item" key={k}>
                  <div className="t">{it.title}</div>
                  <div className="m">
                    {it.overdue ? <span className="alert-line">Pehle se reh gaya</span> : it.time ? `${fmt(it.time)} ${ampm(it.time)}` : ''}
                    {it.card ? ` · ${it.card}` : ''}
                  </div>
                  <div className="seg" role="group" aria-label={`${it.title}: kya hua?`}>
                    {OPTIONS.map((o) => (
                      <button key={o.s} data-s={o.s} aria-pressed={ans[k] === o.s} onClick={() => setAns((a) => ({ ...a, [k]: o.s }))}>{o.label}</button>
                    ))}
                  </div>
                </div>
              );
            })}
          </section>
        );
      })}

      {day && (
        <>
          <h2 className="h-section">Aaj kya seekha?</h2>
          <textarea className="textarea" value={learned} onChange={(e) => setLearned(e.target.value)} placeholder="Do teen lines kaafi hain. Journal mein save hoga." />
          <h2 className="h-section">Kal ka sab se zaroori kaam</h2>
          <input className="input" value={top} onChange={(e) => setTop(e.target.value)} placeholder="Jaise: client ko proposal bhejna" />
          <h2 className="h-section">Din kaisa raha?</h2>
          <div className="moods" role="group" aria-label="Mood 1 se 5">
            {[1, 2, 3, 4, 5].map((m) => <button key={m} aria-pressed={mood === m} onClick={() => setMood(m)}>{m}</button>)}
          </div>
          <button className="btn primary wide big" style={{ marginTop: 24 }} disabled={busy} onClick={submit}>
            {busy ? 'Save ho raha hai…' : day.saved || result ? 'Audit update karo' : `Audit save karo${day.items.length ? ` (${answered}/${day.items.length})` : ''}`}
          </button>
        </>
      )}

      {last7.length > 0 && (
        <>
          <h2 className="h-section">Pichle audits</h2>
          <div className="bars" aria-label="Pichle dino ke scores">
            {last7.map((a) => (
              <div key={a.date} title={`${a.date}: ${a.score}%`}>
                <i style={{ height: `${Math.max(3, a.score * 0.7)}px` }} />
                <span>{a.score}</span>
                <span>{new Date(`${a.date}T12:00:00+05:00`).toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'Asia/Karachi' })}</span>
              </div>
            ))}
          </div>
        </>
      )}
    </main>
  );
}
