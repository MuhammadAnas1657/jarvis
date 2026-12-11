import { useCallback, useEffect, useState } from 'react';
import { api, conn, Profile, Settings } from '../api';
import { isNative, notificationStatus, requestNotifications, syncNudges, testNotification } from '../notify';
import { IconX } from '../ui/icons';
import { useToast } from '../ui/toast';
import { longDate, WEEKDAYS } from '../time';

export function Me({ refreshKey, onLogout }: { refreshKey: number; onLogout: () => void }) {
  const [p, setP] = useState<Profile | null>(null);
  const [s, setS] = useState<Settings | null>(null);
  const [notif, setNotif] = useState<string>('…');
  const [err, setErr] = useState<string | null>(null);
  const toast = useToast();

  const load = useCallback(async () => {
    try { const pr = await api.profile(); setP(pr); setS(pr.settings); setErr(null); } catch (e) { setErr((e as Error).message); }
    setNotif(await notificationStatus());
  }, []);
  useEffect(() => { load(); }, [load, refreshKey]);

  const saveSettings = async () => {
    if (!s) return;
    try { await api.saveSettings(null, s); const n = await syncNudges(); toast(isNative() ? `Save ho gaya · ${n} reminders set` : 'Save ho gaya'); }
    catch (e) { toast((e as Error).message); }
  };
  const dropFact = async (id: string) => {
    try { await api.deleteFact(id); setP((x) => x && { ...x, facts: x.facts.filter((f) => f.id !== id) }); } catch (e) { toast((e as Error).message); }
  };
  const enable = async () => {
    const ok = await requestNotifications();
    setNotif(await notificationStatus());
    if (ok) toast(`${await syncNudges()} reminders set ho gaye`);
  };

  const setField = <K extends keyof Settings>(k: K, v: Settings[K]) => setS((x) => (x ? { ...x, [k]: v } : x));
  const lastSync = localStorage.getItem('jarvis.lastSync');

  return (
    <main className="screen">
      <header className="head">
        <div>
          <h1 className="display h-day">{p?.name ?? 'Main'}</h1>
          <p className="h-sub">Jarvis aap ke baare mein kya jaanta hai, aur kab yaad dilata hai.</p>
        </div>
      </header>
      {err && <div className="banner error" role="alert"><span className="grow">{err}</span><button className="btn" onClick={load}>Dobara</button></div>}

      <h2 className="h-section">Reminders</h2>
      {!isNative() && <p className="muted">Reminders Android app mein bajte hain. Browser mein sirf plan dikhta hai.</p>}
      {isNative() && notif !== 'granted' && (
        <div className="banner"><span className="grow">Notifications band hain, is liye reminders nahi aayenge.</span><button className="btn primary" onClick={enable}>On karo</button></div>
      )}
      {isNative() && notif === 'granted' && (
        <p className="muted" style={{ marginTop: 0 }}>
          Agle 7 din ke reminders phone par set hain{lastSync ? ` (last sync ${new Date(lastSync).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })})` : ''}.{' '}
          <button className="chip" onClick={async () => { await testNotification(); toast('5 second mein test aayega'); }}>Test bhejo</button>
        </p>
      )}
      {s && (
        <>
          <div className="row2">
            <label className="field"><span>Subah ka plan</span><input className="input" type="time" value={s.morning_plan} onChange={(e) => setField('morning_plan', e.target.value)} /></label>
            <label className="field"><span>Raat ka review</span><input className="input" type="time" value={s.nightly_review} onChange={(e) => setField('nightly_review', e.target.value)} /></label>
            <label className="field"><span>Check-in</span><input className="input" type="time" value={s.midday_checkin} onChange={(e) => setField('midday_checkin', e.target.value)} /></label>
            <label className="field"><span>Block se pehle (min)</span><input className="input" type="number" min={0} max={120} value={s.block_lead_minutes} onChange={(e) => setField('block_lead_minutes', Number(e.target.value))} /></label>
          </div>
          <div className="row2">
            <label className="field"><span>Weekly review ka din</span>
              <select className="input" value={s.weekly_review_day} onChange={(e) => setField('weekly_review_day', e.target.value)}>{WEEKDAYS.map((d) => <option key={d}>{d}</option>)}</select>
            </label>
            <label className="field"><span>Waqt</span><input className="input" type="time" value={s.weekly_review_time} onChange={(e) => setField('weekly_review_time', e.target.value)} /></label>
          </div>
          <label className="switch"><span>Saare reminders on</span>
            <input type="checkbox" checked={s.nudges_enabled} onChange={(e) => setField('nudges_enabled', e.target.checked)} style={{ width: 24, height: 24 }} />
          </label>
          <button className="btn primary wide" onClick={saveSettings}>Reminder settings save karo</button>
        </>
      )}

      <h2 className="h-section">Jarvis ko yaad hai</h2>
      {p && p.facts.length === 0 && <div className="empty"><b>Abhi kuch nahi</b>Baat karte hue batao, jaise "main raat ko parhna pasand karta hoon".</div>}
      <ul className="list">
        {p?.facts.slice().reverse().map((f) => (
          <li key={f.id}><span className="grow">{f.text}</span><button className="fact-x" aria-label={`Bhool jao: ${f.text}`} onClick={() => dropFact(f.id)}><IconX size={18} /></button></li>
        ))}
      </ul>

      {p && p.journal.length > 0 && (
        <>
          <h2 className="h-section">Journal</h2>
          <ul className="list">
            {p.journal.map((j) => (<li key={j.id} style={{ display: 'block' }}><div className="journal-date">{longDate(j.date)}</div>{j.text}</li>))}
          </ul>
        </>
      )}

      <h2 className="h-section">Connection</h2>
      <p className="muted" style={{ marginTop: 0, wordBreak: 'break-all' }}>{conn.server || 'Isi website ka server'}</p>
      <button className="btn ghost wide" onClick={() => { if (window.confirm('Is phone se disconnect karein? Data server par mehfooz rahega.')) onLogout(); }}>Disconnect</button>
    </main>
  );
}
