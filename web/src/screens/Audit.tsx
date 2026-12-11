import { useCallback, useEffect, useRef, useState } from 'react';
import { api, AuditDay, AuditSaved, AuditStatus } from '../api';
import { useToast } from '../ui/toast';
import { ampm, fmt, longDate } from '../time';

const OPTIONS: { s: AuditStatus; label: string }[] = [
  { s: 'done', label: 'Done' }, { s: 'partial', label: 'Partly' }, { s: 'missed', label: 'Missed' }, { s: 'tomorrow', label: 'Tomorrow' },
];
const GROUPS: { kind: string; title: string }[] = [
  { kind: 'block', title: 'Routine' }, { kind: 'task', title: 'Tasks' }, { kind: 'learning', title: 'Learning' },
];
const keyOf = (kind: string, id: string) => `${kind}:${id}`;

function CountUp({ value }: { value: number }) {
  const [v, setV] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    const start = performance.now(), a = from.current, reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) { setV(value); from.current = value; return; }
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - start) / 700), e = 1 - Math.pow(1 - k, 3);
      setV(Math.round(a + (value - a) * e));
      if (k < 1) raf = requestAnimationFrame(step); else from.current = value;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <>{v}</>;
}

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
      toast('Audit saved');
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
          <h1 className="display h-day">Nightly audit</h1>
          <p className="h-sub">{day ? `${day.weekday}, ${longDate(day.date)}` : '…'} · {day?.streak ? `${day.streak}-day streak` : 'Start your streak today'}</p>
        </div>
      </header>
      {err && <div className="banner error" role="alert"><span className="grow">{err}</span><button className="btn" onClick={load}>Retry</button></div>}

      {shown && (
        <section aria-live="polite" style={{ marginTop: 12 }}>
          <div className="score"><span className="v num"><CountUp value={shown.score} />%</span><span className="muted">today's score</span></div>
          <p className="muted" style={{ margin: 0 }}>
            {shown.counts.done} done, {shown.counts.partial} partly, {shown.counts.missed} missed, {shown.counts.tomorrow} moved to tomorrow.
            {result?.tomorrow_top && ` Tomorrow's top priority is on your list for 9 am.`}
          </p>
        </section>
      )}

      {day && day.items.length === 0 && !result && (
        <div className="empty"><b>Nothing to review today</b>No routine blocks or tasks. Write below what you did and learned.</div>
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
                    {it.overdue ? <span className="alert-line">Overdue</span> : it.time ? `${fmt(it.time)} ${ampm(it.time)}` : ''}
                    {it.card ? ` · ${it.card}` : ''}
                  </div>
                  <div className="seg" role="group" aria-label={`${it.title}: how did it go?`}>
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
          <h2 className="h-section">What did you learn today?</h2>
          <textarea className="textarea" value={learned} onChange={(e) => setLearned(e.target.value)} placeholder="Two or three lines are enough. Saved to your journal." />
          <h2 className="h-section">Tomorrow's top priority</h2>
          <input className="input" value={top} onChange={(e) => setTop(e.target.value)} placeholder="e.g. Send the proposal to the client" />
          <h2 className="h-section">How was your day?</h2>
          <div className="moods" role="group" aria-label="Mood from 1 to 5">
            {[1, 2, 3, 4, 5].map((m) => <button key={m} aria-pressed={mood === m} onClick={() => setMood(m)}>{m}</button>)}
          </div>
          <button className="btn primary wide big" style={{ marginTop: 24 }} disabled={busy} onClick={submit}>
            {busy ? 'Saving…' : day.saved || result ? 'Update audit' : `Save audit${day.items.length ? ` (${answered}/${day.items.length})` : ''}`}
          </button>
        </>
      )}

      {last7.length > 0 && (
        <>
          <h2 className="h-section">Recent audits</h2>
          <div className="bars" aria-label="Scores of recent days">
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
