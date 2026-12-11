import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { api, Block, Day, Slot, Task } from '../api';
import { Proposals } from '../ui/Proposals';
import { Sheet } from '../ui/Sheet';
import { IconCheck, IconLeft, IconMoon, IconRight } from '../ui/icons';
import { useToast } from '../ui/toast';
import { addDays, ampm, duration, fmt, greeting, isoHHMM, longDate, nowPK, skyAt, toMin } from '../time';

type Row =
  | { kind: 'block'; start: string; end: string; block: Block }
  | { kind: 'task'; start: string; end: string; task: Task }
  | { kind: 'gap'; start: string; end: string; slot: Slot };

function buildRows(day: Day, nowMin: number | null): Row[] {
  const pad = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  const rows: Row[] = [
    ...day.blocks.map((b) => ({ kind: 'block' as const, start: b.start, end: b.end, block: b })),
    ...day.tasks.map((t) => {
      const s = isoHHMM(t.due!);
      const e = Math.min(toMin(s) + (t.duration_minutes || 30), 1439);
      return { kind: 'task' as const, start: s, end: pad(e), task: t };
    }),
    ...day.free_slots
      .map((s) => {
        // on today, hide the part of a free slot that is already over
        if (nowMin === null || toMin(s.start) >= nowMin) return s;
        const start = Math.ceil(nowMin / 15) * 15;
        return { ...s, start: pad(start), minutes: toMin(s.end) - start };
      })
      .filter((s) => s.minutes >= 45)
      .map((s) => ({ kind: 'gap' as const, start: s.start, end: s.end, slot: s })),
  ];
  return rows.sort((a, b) => a.start.localeCompare(b.start) || (a.kind === 'gap' ? 1 : -1));
}

export function Today({ refreshKey, onChanged, week, onOpenAudit, onOpenLearning }: { refreshKey: number; onChanged: () => void; week?: { percent: number; done: number; total: number }; onOpenAudit: () => void; onOpenLearning: () => void }) {
  const [date, setDate] = useState(nowPK().date);
  const [day, setDay] = useState<Day | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [now, setNow] = useState(nowPK());
  const [adding, setAdding] = useState<{ when: string; label: string } | null>(null);
  const toast = useToast();

  const load = useCallback(async () => {
    try {
      setDay(await api.today(date));
      setErr(null);
    } catch (e) {
      setErr((e as Error).message);
    }
  }, [date]);

  useEffect(() => { load(); }, [load, refreshKey]);
  useEffect(() => { const t = setInterval(() => setNow(nowPK()), 30000); return () => clearInterval(t); }, []);

  const isToday = date === now.date;
  const rows = useMemo(() => (day ? buildRows(day, isToday ? now.minutes : null) : []), [day, isToday, now.minutes]);
  const nowIndex = isToday ? rows.findIndex((r) => toMin(r.start) > now.minutes) : -1;

  const toggleBlock = async (b: Block) => {
    setDay((d) => d && { ...d, blocks: d.blocks.map((x) => (x.id === b.id ? { ...x, done: !x.done } : x)) });
    try { await api.blockDone(b.id, date, !b.done); } catch (e) { toast((e as Error).message); load(); }
  };
  const finishTask = async (t: Task) => {
    try { await api.patchTask(t.id, { status: 'done' }); toast(`Done: ${t.title}`); onChanged(); }
    catch (e) { toast((e as Error).message); }
  };

  const nowRow = (
    <div className="now-row" key="now" aria-label={`Now ${now.hhmm}`}>
      <span className="t">{fmt(now.hhmm)}</span><span className="dot" /><span className="rule" />
    </div>
  );

  return (
    <main className="screen">
      <header className="head">
        <div>
          <h1 className="display h-day">{day?.weekday ?? '…'}</h1>
          <p className="h-sub">{isToday ? `${greeting(now.minutes)}, ${longDate(date)}` : longDate(date)}</p>
        </div>
        <div className="daynav">
          <button className="iconbtn" aria-label="Nightly audit" onClick={onOpenAudit}><IconMoon size={20} /></button>
          <button className="iconbtn" aria-label="Previous day" onClick={() => setDate(addDays(date, -1))}><IconLeft /></button>
          <button className="iconbtn" aria-label="Next day" onClick={() => setDate(addDays(date, 1))}><IconRight /></button>
        </div>
      </header>
      {!isToday && <button className="chip" style={{ marginTop: 12 }} onClick={() => setDate(now.date)}>Back to today</button>}
      {isToday && week && week.total > 0 && (
        <div className="week-meter" aria-label={`Routine this week ${week.percent} percent`}>
          <span>This week</span>
          <span className="track"><span className="fill" style={{ display: 'block', width: `${week.percent}%` }} /></span>
          <span className="num">{week.done}/{week.total}</span>
        </div>
      )}

      {err && <div className="banner error" role="alert"><span className="grow">{err}</span><button className="btn" onClick={load}>Retry</button></div>}
      {day && <Proposals items={day.proposals} onDone={onChanged} />}

      {isToday && day && !day.audit_done && now.minutes >= 17 * 60 && (
        <div className="audit-cta">
          <div className="grow"><b>Your nightly audit is waiting</b><div className="muted">2 minutes: what got done, what slipped, what moves to tomorrow.</div></div>
          <button className="btn primary" onClick={onOpenAudit}>Start audit</button>
        </div>
      )}

      {isToday && day?.learning && (
        <div className="today-learn">
          <div className="grow">
            <div className="muted" style={{ fontSize: 14 }}>Learn today: {day.learning.card}</div>
            <button className="linkbtn" style={{ padding: 0, textAlign: 'left', textDecoration: 'none', fontSize: 17 }} onClick={onOpenLearning}>{day.learning.step}</button>
          </div>
          <button className="check" aria-label={`Mark ${day.learning.step} done`} onClick={async () => {
            try { await api.setStep(day.learning!.card_id, day.learning!.step_id, true); toast('Step done. Nice work!'); onChanged(); }
            catch (e) { toast((e as Error).message); }
          }}><IconCheck /></button>
        </div>
      )}

      {isToday && day && day.overdue.length > 0 && (
        <>
          <h2 className="h-section">Overdue</h2>
          <ul className="list">
            {day.overdue.map((t) => (
              <li key={t.id}>
                <div className="grow"><div className="blk-title">{t.title}</div><div className="blk-meta alert-line">{t.due && `${longDate(t.due.slice(0, 10))}, ${fmt(isoHHMM(t.due))} ${ampm(isoHHMM(t.due))}`}</div></div>
                <button className="check" aria-label={`Mark ${t.title} done`} onClick={() => finishTask(t)}><IconCheck /></button>
              </li>
            ))}
          </ul>
        </>
      )}

      {!day && !err && <div aria-busy="true">{[0, 1, 2, 3].map((i) => <div className="skeleton" key={i} style={{ width: `${90 - i * 12}%` }} />)}</div>}

      {day && rows.length === 0 && (
        <div className="empty"><b>Nothing planned yet</b>Tap the mic and say something like "gym tomorrow at 5" or "kal 5 baje gym".</div>
      )}

      {day && rows.length > 0 && (
        <div className="timeline">
          {rows.map((r, i) => {
            const [c1, c2] = skyAt(toMin(r.start));
            const past = isToday && toMin(r.end) <= now.minutes;
            const key = r.kind === 'block' ? r.block.id : r.kind === 'task' ? r.task.id : `gap${r.start}`;
            return (
              <Fragment key={key}>
                {i === nowIndex && nowRow}
                <div className="tl-time tl-anim" style={{ animationDelay: `${i * 40}ms` }}>{fmt(r.start)}<small>{ampm(r.start)}</small></div>
                <div className="tl-sky" style={{ background: `linear-gradient(${c1}, ${skyAt(toMin(r.end))[0] ?? c2})`, opacity: r.kind === 'gap' ? 0.35 : 1 }} />
                <div className={`tl-item tl-anim ${r.kind === 'gap' ? 'gap' : ''}`} style={{ animationDelay: `${i * 40}ms` }}>
                  {r.kind === 'block' && (
                    <div className={`blk ${r.block.done ? 'done' : ''} ${past ? 'past' : ''}`}>
                      <div className="body">
                        <p className="blk-title">{r.block.title}</p>
                        <div className="blk-meta">{fmt(r.block.start)}–{fmt(r.block.end)} {ampm(r.block.end)} · {duration(toMin(r.block.end) - toMin(r.block.start))}</div>
                      </div>
                      <button className={`check ${r.block.done ? 'on' : ''}`} aria-pressed={!!r.block.done}
                        aria-label={`${r.block.title}: ${r.block.done ? 'done' : 'mark done'}`} onClick={() => toggleBlock(r.block)}><IconCheck /></button>
                    </div>
                  )}
                  {r.kind === 'task' && (
                    <div className={`blk ${past ? 'past' : ''}`}>
                      <div className="body">
                        <p className="blk-title"><span className={`tag-task ${r.task.priority === 'high' ? 'tag-high' : ''}`}>{r.task.priority === 'high' ? 'Priority' : 'Task'}</span>{r.task.title}</p>
                        {r.task.notes && <div className="blk-meta">{r.task.notes}</div>}
                      </div>
                      <button className="check" aria-label={`Mark ${r.task.title} done`} onClick={() => finishTask(r.task)}><IconCheck /></button>
                    </div>
                  )}
                  {r.kind === 'gap' && (
                    <button className="gap-btn" onClick={() => setAdding({ when: `${date}T${r.start}:00+05:00`, label: `${fmt(r.start)} ${ampm(r.start)}` })}>
                      <b>{duration(r.slot.minutes)} free</b>. Add something here?
                    </button>
                  )}
                </div>
              </Fragment>
            );
          })}
          {nowIndex === -1 && isToday && nowRow}
        </div>
      )}

      {day && day.inbox.length > 0 && (
        <>
          <h2 className="h-section">Anytime tasks</h2>
          <ul className="list">
            {day.inbox.map((t) => (
              <li key={t.id}><div className="grow blk-title">{t.title}</div>
                <button className="check" aria-label={`Mark ${t.title} done`} onClick={() => finishTask(t)}><IconCheck /></button></li>
            ))}
          </ul>
        </>
      )}

      {day && day.done_tasks.length > 0 && (
        <>
          <h2 className="h-section">Completed</h2>
          <ul className="list">{day.done_tasks.map((t) => <li key={t.id} className="muted">{t.title}</li>)}</ul>
        </>
      )}

      {adding && <QuickAdd when={adding.when} label={adding.label} onClose={() => setAdding(null)} onSaved={() => { setAdding(null); onChanged(); }} />}
    </main>
  );
}

function QuickAdd({ when, label, onClose, onSaved }: { when: string; label: string; onClose: () => void; onSaved: () => void }) {
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const save = async () => {
    if (!title.trim()) return;
    setBusy(true);
    try { await api.addTask(title.trim(), when); toast('Task added'); onSaved(); }
    catch (e) { toast((e as Error).message); setBusy(false); }
  };
  return (
    <Sheet title={`At ${label}`} onClose={onClose}>
      <label className="field"><span>What do you want to do?</span>
        <input className="input" autoFocus value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} placeholder="e.g. React course, module 3" />
      </label>
      <button className="btn primary wide" disabled={busy || !title.trim()} onClick={save}>Add task</button>
    </Sheet>
  );
}
