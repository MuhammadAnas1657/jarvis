import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { api, Block, Day, Slot, Task } from '../api';
import { Proposals } from '../ui/Proposals';
import { TaskSheet } from '../ui/TaskSheet';
import { IconCheck, IconLeft, IconMoon, IconPlus, IconRight } from '../ui/icons';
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
  const [editing, setEditing] = useState<{ task?: Task; time?: string } | null>(null);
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
  // Ticking is a toggle: a finished task stays where it is (ticked) and can be unticked until the day is over.
  const toggleTask = async (t: Task) => {
    const next = t.status === 'done' ? 'planned' : 'done';
    const flip = (l: Task[]) => l.map((x) => (x.id === t.id ? { ...x, status: next as Task['status'] } : x));
    setDay((d) => d && { ...d, tasks: flip(d.tasks), inbox: flip(d.inbox), overdue: d.overdue.filter((x) => next === 'planned' || x.id !== t.id) });
    try { await api.patchTask(t.id, { status: next }); if (next === 'done') toast(`Done: ${t.title}`); onChanged(); }
    catch (e) { toast((e as Error).message); load(); }
  };
  const toggleStep = async (card_id: string, step_id: string, done: boolean) => {
    try { await api.setStep(card_id, step_id, done); if (done) toast('Step done. Nice work!'); onChanged(); }
    catch (e) { toast((e as Error).message); }
  };
  const taskCheck = (t: Task) => (
    <button className={`check ${t.status === 'done' ? 'on' : ''}`} aria-pressed={t.status === 'done'}
      aria-label={`${t.title}: ${t.status === 'done' ? 'done, tap to undo' : 'mark done'}`} onClick={() => toggleTask(t)}><IconCheck /></button>
  );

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
          <button className="iconbtn" aria-label="Add a task" onClick={() => setEditing({})}><IconPlus size={20} /></button>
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

      {isToday && day && [...(day.learning_done ?? []), ...(day.learning ? [day.learning] : [])].map((l, i, all) => {
        const done = i < all.length - (day.learning ? 1 : 0);
        return (
          <div className={`today-learn ${done ? 'done' : ''}`} key={l.step_id}>
            <div className="grow">
              <div className="muted" style={{ fontSize: 14 }}>{done ? 'Learned today' : 'Learn today'}: {l.card}</div>
              <button className="linkbtn learn-step" onClick={onOpenLearning}>{l.step}</button>
            </div>
            <button className={`check ${done ? 'on' : ''}`} aria-pressed={done} aria-label={`${l.step}: ${done ? 'done, tap to undo' : 'mark done'}`}
              onClick={() => toggleStep(l.card_id, l.step_id, !done)}><IconCheck /></button>
          </div>
        );
      })}

      {isToday && day && day.overdue.length > 0 && (
        <>
          <h2 className="h-section">Overdue</h2>
          <ul className="list">
            {day.overdue.map((t) => (
              <li key={t.id}>
                <div className="grow tap" role="button" tabIndex={0} onClick={() => setEditing({ task: t })}><div className="blk-title">{t.title}</div><div className="blk-meta alert-line">{t.due && `${longDate(t.due.slice(0, 10))}, ${fmt(isoHHMM(t.due))} ${ampm(isoHHMM(t.due))}`}</div></div>
                {taskCheck(t)}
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
                    <div className={`blk ${r.task.status === 'done' ? 'done' : ''} ${past ? 'past' : ''}`}>
                      <div className="body tap" role="button" tabIndex={0} aria-label={`Edit ${r.task.title}`} onClick={() => setEditing({ task: r.task })}
                        onKeyDown={(e) => e.key === 'Enter' && setEditing({ task: r.task })}>
                        <p className="blk-title"><span className={`tag-task ${r.task.priority === 'high' ? 'tag-high' : ''}`}>{r.task.priority === 'high' ? 'Priority' : 'Task'}</span>{r.task.title}</p>
                        <div className="blk-meta">{fmt(r.start)}–{fmt(r.end)} {ampm(r.end)} · {duration(r.task.duration_minutes || 30)}{r.task.notes ? ` · ${r.task.notes}` : ''}</div>
                      </div>
                      {taskCheck(r.task)}
                    </div>
                  )}
                  {r.kind === 'gap' && (
                    <button className="gap-btn" onClick={() => setEditing({ time: r.start })}>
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
              <li key={t.id} className={t.status === 'done' ? 'done' : ''}>
                <div className="grow blk-title tap" role="button" tabIndex={0} onClick={() => setEditing({ task: t })}>{t.title}</div>
                {taskCheck(t)}
              </li>
            ))}
          </ul>
        </>
      )}

      {editing && <TaskSheet task={editing.task} date={date} time={editing.time} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); onChanged(); }} />}
    </main>
  );
}
