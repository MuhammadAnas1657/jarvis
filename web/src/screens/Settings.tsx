import { ReactNode, useCallback, useEffect, useState } from 'react';
import { api, conn, Me, Profile, Settings as S, ThemeName } from '../api';
import { alarmPrefs, alarmStatus, AlarmPrefs, alarmsSupported, openFullScreenSettings, setAlarmPrefs, testAlarm } from '../alarm';
import { isNative, notificationStatus, requestNotifications, syncNudges, testNotification } from '../notify';
import { applyTheme, THEMES } from '../theme';
import { GroqKeyForm } from '../ui/GroqKeyForm';
import { IconBook, IconLeft, IconMe, IconMic, IconMoon, IconPhone, IconRight, IconSpark, IconSun, IconUsers, IconX } from '../ui/icons';
import { useToast } from '../ui/toast';
import { applyUpdate, checkForUpdate, currentVersionLabel, Update } from '../updates';
import { longDate, WEEKDAYS } from '../time';

type Section = 'ai' | 'reminders' | 'learning' | 'theme' | 'account' | 'memory' | 'app';

type Props = { me: Me; refreshKey: number; onLogout: () => void; onMeChanged: () => void; onOpen: (t: 'audit' | 'admin') => void; initial?: Section | null };

export function Settings({ me, refreshKey, onLogout, onMeChanged, onOpen, initial }: Props) {
  const [p, setP] = useState<Profile | null>(null);
  const [s, setS] = useState<S | null>(null);
  const [name, setName] = useState('');
  const [notif, setNotif] = useState('…');
  const [apk, setApk] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<Section | null>(initial ?? null);
  const toast = useToast();
  const isAdmin = me.user.role === 'admin';

  const load = useCallback(async () => {
    try { const pr = await api.profile(); setP(pr); setS(pr.settings); setName(pr.name || me.name); setErr(null); }
    catch (e) { setErr((e as Error).message); }
    setNotif(await notificationStatus());
  }, [me.name]);
  useEffect(() => { load(); }, [load, refreshKey]);
  useEffect(() => { api.appInfo().then((i) => setApk(i.apk_url)).catch(() => {}); }, []);
  useEffect(() => { if (initial) setOpen(initial); }, [initial]);

  const setField = <K extends keyof S>(k: K, v: S[K]) => setS((x) => (x ? { ...x, [k]: v } : x));
  const save = async (msg = 'Saved') => {
    if (!s) return;
    try {
      await api.saveSettings(name.trim() || null, s);
      const n = await syncNudges();
      toast(isNative() ? `${msg}. ${n} reminders set` : msg);
      onMeChanged();
    } catch (e) { toast((e as Error).message); }
  };

  const themeLabel = THEMES.find((t) => t.id === s?.theme)?.label ?? '';
  const rows: { group: string; items: { id: Section; icon: ReactNode; title: string; status: string; warn?: boolean }[] }[] = [
    { group: 'Assistant', items: [
      { id: 'ai', icon: <IconMic size={20} />, title: 'Voice and AI', status: me.llm ? 'On' : 'Off: add your Groq key', warn: !me.llm },
    ] },
    { group: 'Your day', items: [
      { id: 'reminders', icon: <IconSun size={20} />, title: 'Reminders and alarms', status: s ? (s.nudges_enabled ? `Wake ${s.wake_time} · sleep ${s.sleep_time}` : 'Off') : '' },
      { id: 'learning', icon: <IconBook size={20} />, title: 'Learning schedule', status: s ? `${s.learning_minutes} min at ${s.learning_time}` : '' },
    ] },
    { group: 'You', items: [
      { id: 'account', icon: <IconMe size={20} />, title: 'Profile and password', status: me.user.email },
      { id: 'memory', icon: <IconSpark size={20} />, title: 'What Jarvis remembers', status: p ? `${p.facts.length} ${p.facts.length === 1 ? 'fact' : 'facts'}` : '' },
      { id: 'theme', icon: <IconMoon size={20} />, title: 'Theme', status: themeLabel },
    ] },
    { group: 'App', items: [
      { id: 'app', icon: <IconPhone size={20} />, title: isNative() ? 'App version and updates' : 'Android app and updates', status: currentVersionLabel() },
    ] },
  ];

  const titleOf = (id: Section) => rows.flatMap((g) => g.items).find((r) => r.id === id)?.title ?? '';

  return (
    <main className="screen settings">
      <header className="head">
        <div>
          <h1 className="display h-day">Settings</h1>
          <p className="h-sub">{me.name || me.user.name}{isAdmin ? ' · admin' : ''}{p?.streak ? ` · ${p.streak}-day audit streak` : ''}</p>
        </div>
      </header>
      {err && <div className="banner error" role="alert"><span className="grow">{err}</span><button className="btn" onClick={load}>Retry</button></div>}

      <div className={`set-wrap ${open ? 'has-open' : ''}`}>
        <nav className="set-list" aria-label="Settings sections">
          <div className="set-group mobile-only">
            <button className="set-row" onClick={() => onOpen('audit')}><span className="set-ic"><IconMoon size={20} /></span><span className="set-txt"><b>Nightly audit</b><small>Review today</small></span><IconRight size={18} /></button>
            {isAdmin && <button className="set-row" onClick={() => onOpen('admin')}><span className="set-ic"><IconUsers size={20} /></span><span className="set-txt"><b>Approve users</b><small>New signups</small></span><IconRight size={18} /></button>}
          </div>
          {rows.map((g) => (
            <div className="set-group" key={g.group}>
              <h2 className="set-group-title">{g.group}</h2>
              {g.items.map((r) => (
                <button key={r.id} className="set-row" aria-current={open === r.id ? 'page' : undefined} onClick={() => { setOpen(r.id); window.scrollTo(0, 0); }}>
                  <span className="set-ic">{r.icon}</span>
                  <span className="set-txt"><b>{r.title}</b><small className={r.warn ? 'warn' : ''}>{r.status}</small></span>
                  <IconRight size={18} />
                </button>
              ))}
            </div>
          ))}
          <button className="btn ghost wide" style={{ marginTop: 18 }} onClick={() => { if (window.confirm('Log out?')) onLogout(); }}>Log out</button>
        </nav>

        <section className="set-panel" aria-label={open ? titleOf(open) : undefined}>
          {open && (
            <>
              <button className="set-back" onClick={() => setOpen(null)}><IconLeft size={18} /> Settings</button>
              <h2 className="set-title">{titleOf(open)}</h2>
            </>
          )}
          {!open && <div className="set-empty muted">Pick a section on the left.</div>}

          {open === 'ai' && (
            <>
              <p className="muted lead">
                {me.llm
                  ? (me.user.has_groq_key ? 'Your Groq key is active, so voice and the smart assistant are on.' : 'Voice and the smart assistant are on with the server keys. You can add your own key as a backup.')
                  : 'Jarvis uses Groq (free) to understand your voice and plan for you. Add your key once and voice starts working.'}
              </p>
              <GroqKeyForm active={me.user.has_groq_key} onSaved={onMeChanged} />
              {me.user.has_groq_key && <button className="btn ghost" style={{ marginTop: 12 }} onClick={async () => { await api.deleteGroqKey(); toast('Key removed'); onMeChanged(); }}>Remove my key</button>}
            </>
          )}

          {open === 'reminders' && s && (
            <Reminders s={s} setField={setField} notif={notif} setNotif={setNotif} onSave={() => save()} />
          )}

          {open === 'learning' && s && (
            <>
              <p className="muted lead">The default pace for new learning topics: how long a day, and on which days.
                Each project or topic can override this in Work.</p>
              <div className="row2">
                <label className="field"><span>Minutes per day</span><input className="input" type="number" min={10} max={240} value={s.learning_minutes} onChange={(e) => setField('learning_minutes', Number(e.target.value))} /></label>
                <label className="field"><span>Time of day</span><input className="input" type="time" value={s.learning_time} onChange={(e) => setField('learning_time', e.target.value)} /></label>
              </div>
              <div className="field"><span>Days</span>
                <div className="dpills daypills" role="group" aria-label="Learning days">
                  {WEEKDAYS.map((d) => (
                    <button key={d} className="daypill" aria-pressed={s.learning_days.includes(d)}
                      onClick={() => setField('learning_days', s.learning_days.includes(d) ? s.learning_days.filter((x) => x !== d) : [...s.learning_days, d])}>{d.slice(0, 2)}</button>
                  ))}
                </div>
              </div>
              <button className="btn primary wide" style={{ marginTop: 18 }} onClick={() => save()}>Save learning schedule</button>
            </>
          )}

          {open === 'theme' && (
            <div className="swatches">
              {THEMES.map((t) => (
                <button key={t.id} className="swatch" aria-pressed={s?.theme === t.id} onClick={async () => {
                  applyTheme(t.id); setField('theme', t.id as ThemeName);
                  try { await api.saveSettings(null, { theme: t.id }); onMeChanged(); } catch (e) { toast((e as Error).message); }
                }}>
                  <div className="sw-top" style={{ background: t.bg }}>
                    <i style={{ height: 40, background: t.accent }} /><i style={{ height: 26, background: t.done }} /><i style={{ height: 34, background: t.ink }} />
                  </div>
                  <div className="sw-name">{t.label}</div>
                </button>
              ))}
            </div>
          )}

          {open === 'account' && <Account name={name} setName={setName} email={me.user.email} onSaveName={() => save('Name saved')} />}

          {open === 'memory' && p && (
            <>
              <p className="muted lead">Things you told Jarvis about yourself. Tap × to make it forget one.</p>
              {p.facts.length === 0 && <div className="empty"><b>Nothing yet</b>Tell Jarvis things about you, like "I prefer studying at night".</div>}
              <ul className="list">
                {p.facts.slice().reverse().map((f) => (
                  <li key={f.id}><span className="grow">{f.text}</span>
                    <button className="fact-x" aria-label={`Forget: ${f.text}`} onClick={async () => {
                      try { await api.deleteFact(f.id); setP((x) => x && { ...x, facts: x.facts.filter((y) => y.id !== f.id) }); } catch (e) { toast((e as Error).message); }
                    }}><IconX size={18} /></button></li>
                ))}
              </ul>
              {p.journal.length > 0 && (
                <>
                  <h3 className="set-sub">Journal</h3>
                  <ul className="list">{p.journal.map((j) => (<li key={j.id} style={{ display: 'block' }}><div className="journal-date">{longDate(j.date)}</div>{j.text}</li>))}</ul>
                </>
              )}
            </>
          )}

          {open === 'app' && <AppSection apk={apk} />}
        </section>
      </div>
    </main>
  );
}

function Reminders({ s, setField, notif, setNotif, onSave }: {
  s: S; setField: <K extends keyof S>(k: K, v: S[K]) => void; notif: string; setNotif: (v: string) => void; onSave: () => void;
}) {
  const toast = useToast();
  const [al, setAl] = useState<AlarmPrefs>(alarmPrefs());
  const [st, setSt] = useState<{ fullScreen: boolean; exact: boolean } | null>(null);
  const lastSync = localStorage.getItem('jarvis.lastSync');
  useEffect(() => { alarmStatus().then(setSt); }, []);
  const setAlarm = async (p: AlarmPrefs) => { setAl(p); setAlarmPrefs(p); const n = await syncNudges(); toast(`${n} reminders set`); };

  return (
    <>
      {!isNative() && <p className="muted lead">Reminders ring in the Android app. Here in the browser you only see the plan.</p>}
      {isNative() && notif !== 'granted' && (
        <div className="banner"><span className="grow">Notifications are off, so nothing will ring.</span>
          <button className="btn primary" onClick={async () => { const ok = await requestNotifications(); setNotif(await notificationStatus()); if (ok) toast(`${await syncNudges()} reminders set`); }}>Turn on</button></div>
      )}

      {alarmsSupported() && (
        <div className="set-card">
          <label className="switch"><span><b>Ring like an alarm clock</b><small className="muted">Tasks, routine blocks and learning ring full screen with the alarm sound until you tap Stop or Snooze.</small></span>
            <input type="checkbox" checked={al.on} onChange={(e) => setAlarm({ ...al, on: e.target.checked })} />
          </label>
          {al.on && (
            <>
              <div className="field"><span>Snooze for</span>
                <div className="chips" role="group" aria-label="Snooze length">
                  {[5, 10, 15, 30].map((m) => <button key={m} className="chip" aria-pressed={al.snooze === m} onClick={() => setAlarm({ ...al, snooze: m })}>{m} min</button>)}
                </div>
              </div>
              {st && !st.fullScreen && (
                <div className="banner"><span className="grow">Allow full-screen alerts so the alarm can cover the lock screen.</span>
                  <button className="btn primary" onClick={() => openFullScreenSettings()}>Allow</button></div>
              )}
              <button className="btn" style={{ marginTop: 12 }} onClick={async () => { await testAlarm(); toast('Test alarm rings in 5 seconds. Lock the phone to see it.'); }}>Ring a test alarm</button>
            </>
          )}
        </div>
      )}

      <h3 className="set-sub">Your day</h3>
      <div className="row2">
        <label className="field"><span>Wake up</span><input className="input" type="time" value={s.wake_time} onChange={(e) => setField('wake_time', e.target.value)} /></label>
        <label className="field"><span>Sleep</span><input className="input" type="time" value={s.sleep_time} onChange={(e) => setField('sleep_time', e.target.value)} /></label>
        <label className="field"><span>Ring before a routine block (min)</span><input className="input" type="number" min={0} max={120} value={s.block_lead_minutes} onChange={(e) => setField('block_lead_minutes', Number(e.target.value))} /></label>
      </div>

      <h3 className="set-sub">Follow-ups</h3>
      <p className="muted lead">Jarvis reminds you the evening before something is planned, and every day after
        if it still isn't ticked off.</p>
      <div className="row2">
        <label className="field"><span>"Tomorrow you planned…"</span><input className="input" type="time" value={s.task_preview_time} onChange={(e) => setField('task_preview_time', e.target.value)} /></label>
        <label className="field"><span>Daily nudge for what slipped</span><input className="input" type="time" value={s.chase_time} onChange={(e) => setField('chase_time', e.target.value)} /></label>
        <label className="field"><span>Saved-for-later reminder</span><input className="input" type="time" value={s.backlog_time} onChange={(e) => setField('backlog_time', e.target.value)} /></label>
      </div>
      <label className="switch"><span>Remind me about work I saved but haven't scheduled</span>
        <input type="checkbox" checked={s.backlog_nudge} onChange={(e) => setField('backlog_nudge', e.target.checked)} />
      </label>

      <h3 className="set-sub">Check-ins</h3>
      <div className="row2">
        <label className="field"><span>Morning plan</span><input className="input" type="time" value={s.morning_plan} onChange={(e) => setField('morning_plan', e.target.value)} /></label>
        <label className="field"><span>Midday check-in</span><input className="input" type="time" value={s.midday_checkin} onChange={(e) => setField('midday_checkin', e.target.value)} /></label>
        <label className="field"><span>Nightly audit</span><input className="input" type="time" value={s.nightly_review} onChange={(e) => setField('nightly_review', e.target.value)} /></label>
        <label className="field"><span>Weekly review</span>
          <select className="input" value={s.weekly_review_day} onChange={(e) => setField('weekly_review_day', e.target.value)}>{WEEKDAYS.map((d) => <option key={d}>{d}</option>)}</select>
        </label>
        <label className="field"><span>Weekly review time</span><input className="input" type="time" value={s.weekly_review_time} onChange={(e) => setField('weekly_review_time', e.target.value)} /></label>
      </div>
      <label className="switch"><span>All reminders on</span>
        <input type="checkbox" checked={s.nudges_enabled} onChange={(e) => setField('nudges_enabled', e.target.checked)} />
      </label>
      <button className="btn primary wide" style={{ marginTop: 14 }} onClick={onSave}>Save reminders</button>
      {isNative() && notif === 'granted' && (
        <p className="muted small-note" style={{ marginTop: 12 }}>
          Next 7 days are set on this phone{lastSync ? ` (synced ${new Date(lastSync).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })})` : ''}.{' '}
          <button className="chip" onClick={async () => { await testNotification(); toast('A test notification arrives in 5 seconds'); }}>Send a test notification</button>
        </p>
      )}
    </>
  );
}

function Account({ name, setName, email, onSaveName }: { name: string; setName: (v: string) => void; email: string; onSaveName: () => void }) {
  const [pw, setPw] = useState({ old: '', nw: '' });
  const toast = useToast();
  return (
    <>
      <label className="field"><span>Email</span><input className="input" value={email} disabled /></label>
      <label className="field"><span>Name</span><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></label>
      <button className="btn primary" onClick={onSaveName}>Save name</button>
      <h3 className="set-sub">Change password</h3>
      <div className="row2">
        <input className="input" type="password" autoComplete="current-password" placeholder="Current password" value={pw.old} onChange={(e) => setPw({ ...pw, old: e.target.value })} />
        <input className="input" type="password" autoComplete="new-password" placeholder="New password (8+)" value={pw.nw} onChange={(e) => setPw({ ...pw, nw: e.target.value })} />
      </div>
      <button className="btn" style={{ marginTop: 10 }} disabled={!pw.old || pw.nw.length < 8} onClick={async () => {
        try { const r = await api.changePassword(pw.old, pw.nw); conn.setToken(r.token); setPw({ old: '', nw: '' }); toast('Password changed'); }
        catch (e) { toast((e as Error).message); }
      }}>Change password</button>
    </>
  );
}

function AppSection({ apk }: { apk: string | null }) {
  const [upd, setUpd] = useState<Update | null | 'none' | 'checking'>(null);
  const toast = useToast();
  return (
    <>
      <p className="muted lead">{currentVersionLabel()}. Updates never touch your routine, tasks, audits or learning.</p>
      <div className="row-btns">
        <button className="btn" disabled={upd === 'checking'} onClick={async () => {
          setUpd('checking');
          try { setUpd((await checkForUpdate(true)) ?? 'none'); } catch (e) { toast((e as Error).message); setUpd(null); }
        }}>{upd === 'checking' ? 'Checking…' : 'Check for updates'}</button>
        {upd && typeof upd === 'object' && (
          <button className="btn primary" onClick={() => applyUpdate(upd)}>{upd.kind === 'android' ? `Download build ${upd.build}` : 'Reload to update'}</button>
        )}
      </div>
      {upd === 'none' && <p className="muted">You're on the latest version.</p>}
      {!isNative() && apk && (
        <>
          <h3 className="set-sub">Android app</h3>
          <p className="muted" style={{ marginTop: 0 }}>Reminders ring on time on your phone. Install the APK (allow "install unknown apps" when asked), then log in with this account.</p>
          <a className="btn primary" href={apk}><IconPhone /> Download the Android app</a>
        </>
      )}
    </>
  );
}
