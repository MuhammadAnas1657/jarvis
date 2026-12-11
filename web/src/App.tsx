import { useCallback, useEffect, useState } from 'react';
import { App as CapApp } from '@capacitor/app';
import { api, conn } from './api';
import { isNative, notificationStatus, onNudgeTap, requestNotifications, syncNudges } from './notify';
import { Me } from './screens/Me';
import { Routine } from './screens/Routine';
import { Setup } from './screens/Setup';
import { Talk } from './screens/Talk';
import { Today } from './screens/Today';
import { IconMe, IconMic, IconSun, IconWeek } from './ui/icons';
import { ToastProvider } from './ui/toast';

type Tab = 'today' | 'routine' | 'me';

export default function App() {
  const [ready, setReady] = useState(conn.ready);
  const [tab, setTab] = useState<Tab>('today');
  const [talk, setTalk] = useState<{ mode?: string; auto?: boolean } | null>(null);
  const [rk, setRk] = useState(0);
  const [week, setWeek] = useState<{ percent: number; done: number; total: number }>();

  // Any change -> refresh screens and re-plan the phone's reminders.
  const changed = useCallback(() => {
    setRk((k) => k + 1);
    syncNudges().catch(() => {});
  }, []);

  useEffect(() => {
    if (!ready) return;
    api.profile().then((p) => setWeek(p.week)).catch(() => {});
  }, [ready, rk]);

  useEffect(() => {
    if (!ready) return;
    (async () => {
      if (isNative() && (await notificationStatus()) === 'prompt') await requestNotifications();
      syncNudges().catch(() => {});
    })();
    const off = onNudgeTap((kind) => {
      if (kind === 'nightly_review' || kind === 'weekly_review' || kind === 'midday_checkin') setTalk({ mode: kind, auto: false });
      else setTab('today');
    });
    let sub: Promise<{ remove: () => void }> | null = null;
    if (isNative()) {
      sub = CapApp.addListener('appStateChange', ({ isActive }) => { if (isActive) changed(); });
    }
    return () => { off(); sub?.then((s) => s.remove()); };
  }, [ready, changed]);

  if (!ready) return <ToastProvider><Setup onDone={() => setReady(true)} /></ToastProvider>;

  return (
    <ToastProvider>
      <div className="app">
        {tab === 'today' && <Today refreshKey={rk} onChanged={changed} week={week} />}
        {tab === 'routine' && <Routine refreshKey={rk} onChanged={changed} />}
        {tab === 'me' && <Me refreshKey={rk} onLogout={() => { conn.clear(); setReady(false); }} />}

        <nav className="nav" aria-label="Main">
          <div className="nav-inner">
            <button aria-current={tab === 'today' ? 'page' : undefined} onClick={() => setTab('today')}><IconSun />Aaj</button>
            <button aria-current={tab === 'routine' ? 'page' : undefined} onClick={() => setTab('routine')}><IconWeek />Routine</button>
            <button className="mic-fab" aria-label="Jarvis se bolo" onClick={() => setTalk({ auto: true })}><IconMic size={30} /></button>
            <button aria-current={tab === 'me' ? 'page' : undefined} onClick={() => setTab('me')}><IconMe />Main</button>
          </div>
        </nav>
        {talk && <Talk mode={talk.mode} autoRecord={talk.auto} onClose={() => setTalk(null)} onChanged={changed} />}
      </div>
    </ToastProvider>
  );
}
