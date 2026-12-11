import { useCallback, useEffect, useState } from 'react';
import { api, conn, Me, Profile, Settings as S, ThemeName } from '../api';
import { isNative, notificationStatus, requestNotifications, syncNudges, testNotification } from '../notify';
import { applyTheme, THEMES } from '../theme';
import { IconPhone, IconX } from '../ui/icons';
import { useToast } from '../ui/toast';
import { applyUpdate, checkForUpdate, currentVersionLabel, Update } from '../updates';
import { longDate, WEEKDAYS } from '../time';

export function Settings({ me, refreshKey, onLogout, onMeChanged, onOpen }: { me: Me; refreshKey: number; onLogout: () => void; onMeChanged: () => void; onOpen: (t: 'audit' | 'admin') => void }) {
  const [p, setP] = useState<Profile | null>(null);
  const [s, setS] = useState<S | null>(null);
  const [name, setName] = useState('');
  const [notif, setNotif] = useState('…');
  const [apk, setApk] = useState<string | null>(null);
  const [key, setKey] = useState('');
  const [pw, setPw] = useState({ old: '', nw: '' });
  const [err, setErr] = useState<string | null>(null);
  const [upd, setUpd] = useState<Update | null | 'none' | 'checking'>(null);
  const toast = useToast();

  const load = useCallback(async () => {
    try { const pr = await api.profile(); setP(pr); setS(pr.settings); setName(pr.name || me.name); setErr(null); }
    catch (e) { setErr((e as Error).message); }
    setNotif(await notificationStatus());
  }, [me.name]);
  useEffect(() => { load(); }, [load, refreshKey]);
  useEffect(() => { api.appInfo().then((i) => setApk(i.apk_url)).catch(() => {}); }, []);

  const setField = <K extends keyof S>(k: K, v: S[K]) => setS((x) => (x ? { ...x, [k]: v } : x));

  const save = async (msg = 'Saved') => {
    if (!s) return;
    try {
      await api.saveSettings(name.trim() || null, s);
      const n = await syncNudges();
      toast(isNative() ? `${msg}. ${n} reminders scheduled` : msg);
      onMeChanged();
    } catch (e) { toast((e as Error).message); }
  };
  const pickTheme = async (t: ThemeName) => {
    applyTheme(t);
    setField('theme', t);
    try { await api.saveSettings(null, { theme: t }); onMeChanged(); } catch (e) { toast((e as Error).message); }
  };
  const lastSync = localStorage.getItem('jarvis.lastSync');

  return (
    <main className="screen">
      <header className="head">
        <div>
          <h1 className="display h-day">Settings</h1>
          <p className="h-sub">{me.user.email}{me.user.role === 'admin' ? ' · admin' : ''}{p?.streak ? ` · ${p.streak}-day audit streak` : ''}</p>
        </div>
      </header>
      {err && <div className="banner error" role="alert"><span className="grow">{err}</span><button className="btn" onClick={load}>Retry</button></div>}

      <div className="row-btns mobile-only" style={{ marginTop: 18 }}>
        <button className="btn" onClick={() => onOpen('audit')}>Nightly audit</button>
        {me.user.role === 'admin' && <button className="btn" onClick={() => onOpen('admin')}>Approve users</button>}
      </div>

      <h2 className="h-section">Theme</h2>
      <div className="swatches">
        {THEMES.map((t) => (
          <button key={t.id} className="swatch" aria-pressed={s?.theme === t.id} onClick={() => pickTheme(t.id)}>
            <div className="sw-top" style={{ background: t.bg }}>
              <i style={{ height: 40, background: t.accent }} /><i style={{ height: 26, background: t.done }} /><i style={{ height: 34, background: t.ink }} />
            </div>
            <div className="sw-name">{t.label}</div>
          </button>
        ))}
      </div>

      {!isNative() && apk && (
        <>
          <h2 className="h-section">Mobile app</h2>
          <p className="muted" style={{ marginTop: 0 }}>Reminders ring on time on your phone. Install the APK (allow "install unknown apps" when asked), then log in with this account.</p>
          <a className="btn primary" href={apk}><IconPhone /> Download the Android app</a>
        </>
      )}

      <h2 className="h-section">Profile</h2>
      <label className="field"><span>Name</span><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></label>

      <h2 className="h-section">Reminders</h2>
      {!isNative() && <p className="muted" style={{ marginTop: 0 }}>Reminders ring in the Android app. In the browser you only see the plan.</p>}
      {isNative() && notif !== 'granted' && (
        <div className="banner"><span className="grow">Notifications are off, so reminders won't ring.</span>
          <button className="btn primary" onClick={async () => { const ok = await requestNotifications(); setNotif(await notificationStatus()); if (ok) toast(`${await syncNudges()} reminders scheduled`); }}>Turn on</button></div>
      )}
      {isNative() && notif === 'granted' && (
        <p className="muted" style={{ marginTop: 0 }}>
          Reminders for the next 7 days are on this phone{lastSync ? ` (last synced ${new Date(lastSync).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })})` : ''}.{' '}
          <button className="chip" onClick={async () => { await testNotification(); toast('A test reminder arrives in 5 seconds'); }}>Send test</button>
        </p>
      )}
      {s && (
        <>
          <div className="row2">
            <label className="field"><span>Wake up</span><input className="input" type="time" value={s.wake_time} onChange={(e) => setField('wake_time', e.target.value)} /></label>
            <label className="field"><span>Sleep</span><input className="input" type="time" value={s.sleep_time} onChange={(e) => setField('sleep_time', e.target.value)} /></label>
            <label className="field"><span>Morning plan</span><input className="input" type="time" value={s.morning_plan} onChange={(e) => setField('morning_plan', e.target.value)} /></label>
            <label className="field"><span>Nightly audit</span><input className="input" type="time" value={s.nightly_review} onChange={(e) => setField('nightly_review', e.target.value)} /></label>
            <label className="field"><span>Check-in</span><input className="input" type="time" value={s.midday_checkin} onChange={(e) => setField('midday_checkin', e.target.value)} /></label>
            <label className="field"><span>Minutes before a block</span><input className="input" type="number" min={0} max={120} value={s.block_lead_minutes} onChange={(e) => setField('block_lead_minutes', Number(e.target.value))} /></label>
            <label className="field"><span>Weekly review</span>
              <select className="input" value={s.weekly_review_day} onChange={(e) => setField('weekly_review_day', e.target.value)}>{WEEKDAYS.map((d) => <option key={d}>{d}</option>)}</select>
            </label>
            <label className="field"><span>Time</span><input className="input" type="time" value={s.weekly_review_time} onChange={(e) => setField('weekly_review_time', e.target.value)} /></label>
          </div>
          <label className="switch"><span>All reminders on</span>
            <input type="checkbox" checked={s.nudges_enabled} onChange={(e) => setField('nudges_enabled', e.target.checked)} style={{ width: 24, height: 24 }} />
          </label>

          <h2 className="h-section">Learning schedule</h2>
          <div className="row2">
            <label className="field"><span>Minutes per day</span><input className="input" type="number" min={10} max={240} value={s.learning_minutes} onChange={(e) => setField('learning_minutes', Number(e.target.value))} /></label>
            <label className="field"><span>Time of day</span><input className="input" type="time" value={s.learning_time} onChange={(e) => setField('learning_time', e.target.value)} /></label>
          </div>
          <div className="dpills daypills" role="group" aria-label="Learning days">
            {WEEKDAYS.map((d) => (
              <button key={d} className="daypill" aria-pressed={s.learning_days.includes(d)}
                onClick={() => setField('learning_days', s.learning_days.includes(d) ? s.learning_days.filter((x) => x !== d) : [...s.learning_days, d])}>{d.slice(0, 2)}</button>
            ))}
          </div>
          <button className="btn primary wide" style={{ marginTop: 14 }} onClick={() => save()}>Save settings</button>
        </>
      )}

      {me.user.role !== 'admin' && (
        <>
          <h2 className="h-section">AI (voice and assistant)</h2>
          <p className="muted" style={{ marginTop: 0 }}>
            {me.llm ? 'Your Groq key is active, so voice and the smart assistant are on.' : 'Add your free Groq key (console.groq.com → API Keys) to use voice and the smart assistant. The key is stored encrypted.'}
          </p>
          <div style={{ display: 'flex', gap: 8 }}>
            <input className="input" type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder="gsk_…" />
            <button className="btn primary" disabled={!key.trim()} onClick={async () => {
              try { await api.setGroqKey(key.trim()); setKey(''); toast('Key saved'); onMeChanged(); } catch (e) { toast((e as Error).message); }
            }}>Save</button>
          </div>
          {me.llm && <button className="btn ghost" style={{ marginTop: 10 }} onClick={async () => { await api.deleteGroqKey(); toast('Key removed'); onMeChanged(); }}>Remove key</button>}
        </>
      )}

      <h2 className="h-section">Password</h2>
      <div className="row2">
        <input className="input" type="password" autoComplete="current-password" placeholder="Current password" value={pw.old} onChange={(e) => setPw({ ...pw, old: e.target.value })} />
        <input className="input" type="password" autoComplete="new-password" placeholder="New password (8+)" value={pw.nw} onChange={(e) => setPw({ ...pw, nw: e.target.value })} />
      </div>
      <button className="btn" style={{ marginTop: 10 }} disabled={!pw.old || pw.nw.length < 8} onClick={async () => {
        try { const r = await api.changePassword(pw.old, pw.nw); conn.setToken(r.token); setPw({ old: '', nw: '' }); toast('Password changed'); }
        catch (e) { toast((e as Error).message); }
      }}>Change password</button>

      <h2 className="h-section">What Jarvis remembers</h2>
      {p && p.facts.length === 0 && <div className="empty"><b>Nothing yet</b>Tell Jarvis things about you, like "I prefer studying at night".</div>}
      <ul className="list">
        {p?.facts.slice().reverse().map((f) => (
          <li key={f.id}><span className="grow">{f.text}</span>
            <button className="fact-x" aria-label={`Forget: ${f.text}`} onClick={async () => {
              try { await api.deleteFact(f.id); setP((x) => x && { ...x, facts: x.facts.filter((y) => y.id !== f.id) }); } catch (e) { toast((e as Error).message); }
            }}><IconX size={18} /></button></li>
        ))}
      </ul>

      {p && p.journal.length > 0 && (
        <>
          <h2 className="h-section">Journal</h2>
          <ul className="list">{p.journal.map((j) => (<li key={j.id} style={{ display: 'block' }}><div className="journal-date">{longDate(j.date)}</div>{j.text}</li>))}</ul>
        </>
      )}

      <h2 className="h-section">App version</h2>
      <p className="muted" style={{ marginTop: 0 }}>{currentVersionLabel()}. Updates never touch your routine, tasks, audits or learning.</p>
      <div className="row-btns">
        <button className="btn" disabled={upd === 'checking'} onClick={async () => {
          setUpd('checking');
          try { setUpd((await checkForUpdate(true)) ?? 'none'); } catch (e) { toast((e as Error).message); setUpd(null); }
        }}>{upd === 'checking' ? 'Checking…' : 'Check for updates'}</button>
        {upd && typeof upd === 'object' && (
          <button className="btn primary" onClick={() => applyUpdate(upd)}>
            {upd.kind === 'android' ? `Download build ${upd.build}` : 'Reload to update'}
          </button>
        )}
      </div>
      {upd === 'none' && <p className="muted" style={{ marginBottom: 0 }}>You're on the latest version.</p>}

      <button className="btn ghost wide" style={{ marginTop: 30 }} onClick={() => { if (window.confirm('Log out?')) onLogout(); }}>Log out</button>
    </main>
  );
}
