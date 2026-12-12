import { ReactNode, useCallback, useEffect, useState } from 'react';
import { App as CapApp } from '@capacitor/app';
import { api, conn, Me, setUnauthorizedHandler } from './api';
import { isNative, notificationStatus, notifyPendingUsers, onNudgeTap, requestNotifications, syncNudges } from './notify';
import { Admin } from './screens/Admin';
import { Audit } from './screens/Audit';
import { Auth } from './screens/Auth';
import { Landing } from './screens/Landing';
import { Work } from './screens/Work';
import { Onboarding } from './screens/Onboarding';
import { Routine } from './screens/Routine';
import { Settings } from './screens/Settings';
import { Talk } from './screens/Talk';
import { Today } from './screens/Today';
import { applyTheme, restoreTheme } from './theme';
import { IconBook, IconGear, IconMe, IconMic, IconMoon, IconPhone, IconSun, IconUsers, IconWeek, Logo } from './ui/icons';
import { ToastProvider, useToast } from './ui/toast';
import { UpdateBanner } from './ui/UpdateBanner';

type Tab = 'today' | 'routine' | 'audit' | 'learning' | 'settings' | 'admin';
type PublicRoute = 'landing' | 'login' | 'signup';

restoreTheme();

const publicRouteFromPath = (): PublicRoute => {
  if (isNative()) return 'login';
  const p = window.location.pathname;
  return p.startsWith('/signup') ? 'signup' : p.startsWith('/login') ? 'login' : 'landing';
};

export default function App() {
  return <ToastProvider><Root /></ToastProvider>;
}

function Root() {
  const [me, setMe] = useState<Me | null>(null);
  const [checking, setChecking] = useState(conn.loggedIn);
  const [route, setRoute] = useState<PublicRoute>(publicRouteFromPath());

  const go = (r: PublicRoute) => {
    setRoute(r);
    if (!isNative()) window.history.pushState({}, '', r === 'landing' ? '/' : `/${r}`);
  };
  useEffect(() => {
    const pop = () => setRoute(publicRouteFromPath());
    window.addEventListener('popstate', pop);
    return () => window.removeEventListener('popstate', pop);
  }, []);

  const loadMe = useCallback(async () => {
    if (!conn.loggedIn) { setMe(null); setChecking(false); return; }
    try {
      const m = await api.me();
      setMe(m);
      applyTheme(m.settings.theme);
    } catch (e) {
      if ((e as { status?: number }).status === 401) { conn.logout(); setMe(null); }
    } finally { setChecking(false); }
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => { conn.logout(); setMe(null); go(isNative() ? 'login' : 'login'); });
    loadMe();
  }, [loadMe]);

  const logout = () => { conn.logout(); setMe(null); go(isNative() ? 'login' : 'landing'); };

  if (checking) return <div className="splash"><Logo size={72} animate /></div>;

  if (!me) {
    if (route === 'landing') return <Landing go={go} />;
    return <Auth key={route} mode={route} onLoggedIn={() => { setChecking(true); loadMe(); if (!isNative()) window.history.replaceState({}, '', '/app'); }}
      onBack={isNative() ? undefined : () => go('landing')} />;
  }

  if (!me.onboarded) return <Onboarding initialName={me.name || me.user.name} onDone={loadMe} />;

  return <Shell me={me} onLogout={logout} reloadMe={loadMe} />;
}

function Shell({ me, onLogout, reloadMe }: { me: Me; onLogout: () => void; reloadMe: () => void }) {
  const [tab, setTab] = useState<Tab>('today');
  const [talk, setTalk] = useState<{ auto?: boolean } | null>(null);
  const [rk, setRk] = useState(0);
  const [week, setWeek] = useState<{ percent: number; done: number; total: number }>();
  const [pending, setPending] = useState(0);
  const [apk, setApk] = useState<string | null>(null);
  const [resumes, setResumes] = useState(0);
  const toast = useToast();
  const isAdmin = me.user.role === 'admin';

  const changed = useCallback(() => { setRk((k) => k + 1); syncNudges().catch(() => {}); }, []);

  useEffect(() => { api.profile().then((p) => setWeek(p.week)).catch(() => {}); }, [rk]);
  useEffect(() => { if (!isNative()) api.appInfo().then((i) => setApk(i.apk_url)).catch(() => {}); }, []);

  // Admin: watch for new signups waiting for approval.
  useEffect(() => {
    if (!isAdmin) return;
    const check = async () => {
      try {
        const r = await api.adminUsers('pending');
        setPending(r.pending);
        if (await notifyPendingUsers(r.pending)) toast(`${r.pending} new ${r.pending === 1 ? 'user is' : 'users are'} waiting for approval`);
      } catch { /* offline */ }
    };
    check();
    const t = setInterval(check, 60000);
    return () => clearInterval(t);
  }, [isAdmin, rk, toast]);

  useEffect(() => {
    (async () => {
      if (isNative() && (await notificationStatus()) === 'prompt') await requestNotifications();
      syncNudges().catch(() => {});
    })();
    const off = onNudgeTap((kind) => {
      if (kind === 'nightly_review' || kind === 'weekly_review') setTab('audit');
      else if (kind === 'learning' || kind === 'backlog') setTab('learning');
      else if (kind === 'admin_pending') setTab('admin');
      else setTab('today');
    });
    let sub: Promise<{ remove: () => void }> | null = null;
    if (isNative()) sub = CapApp.addListener('appStateChange', ({ isActive }) => { if (isActive) { changed(); setResumes((r) => r + 1); } });
    return () => { off(); sub?.then((s) => s.remove()); };
  }, [changed]);

  const open = (t: Tab) => { setTab(t); window.scrollTo(0, 0); };

  const NAV: { id: Tab; label: string; icon: ReactNode; show: boolean }[] = [
    { id: 'today', label: 'Today', icon: <IconSun />, show: true },
    { id: 'routine', label: 'Routine', icon: <IconWeek />, show: true },
    { id: 'audit', label: 'Audit', icon: <IconMoon />, show: true },
    { id: 'learning', label: 'Work', icon: <IconBook />, show: true },
    { id: 'settings', label: 'Settings', icon: <IconGear />, show: true },
    { id: 'admin', label: 'Users', icon: <IconUsers />, show: isAdmin },
  ];

  return (
    <div className="shell">
      <aside className="side" aria-label="Main">
        <div className="brand"><Logo size={34} /> Jarvis</div>
        {NAV.filter((n) => n.show).map((n) => (
          <button key={n.id} className="nav-item" aria-current={tab === n.id ? 'page' : undefined} onClick={() => open(n.id)}>
            {n.icon}{n.label}{n.id === 'admin' && pending > 0 && <span className="badge">{pending}</span>}
          </button>
        ))}
        <button className="talk-btn" onClick={() => setTalk({ auto: false })}><IconMic /> Talk to Jarvis</button>
        <div className="spacer" />
        <div className="who">{me.name || me.user.name}<br />{me.user.email}</div>
      </aside>

      <div className="main-col app">
        {!isNative() && apk && <div className="topbar"><a className="topbar-dl" href={apk}><IconPhone /> Get the mobile app</a></div>}
        <UpdateBanner checkKey={resumes} />
        {isAdmin && pending > 0 && tab !== 'admin' && (
          <div className="banner" style={{ margin: '12px 20px 0' }} role="status">
            <span className="grow">{pending} new {pending === 1 ? 'user is' : 'users are'} waiting for approval.</span>
            <button className="btn primary" onClick={() => open('admin')}>Review</button>
          </div>
        )}
        <div key={tab} className="screen-anim">
        {tab === 'today' && <Today refreshKey={rk} onChanged={changed} week={week} onOpenAudit={() => open('audit')} onOpenLearning={() => open('learning')} />}
        {tab === 'routine' && <Routine refreshKey={rk} onChanged={changed} />}
        {tab === 'audit' && <Audit refreshKey={rk} onChanged={changed} />}
        {tab === 'learning' && <Work refreshKey={rk} onChanged={changed} />}
        {tab === 'settings' && <Settings me={me} refreshKey={rk} onLogout={onLogout} onMeChanged={() => { reloadMe(); changed(); }} onOpen={open} />}
        {tab === 'admin' && isAdmin && <Admin refreshKey={rk} onChanged={changed} />}
        </div>

        <nav className="nav" aria-label="Main">
          <div className="nav-inner">
            <button aria-current={tab === 'today' ? 'page' : undefined} onClick={() => open('today')}><IconSun />Today</button>
            <button aria-current={tab === 'routine' ? 'page' : undefined} onClick={() => open('routine')}><IconWeek />Routine</button>
            <button className="mic-fab" aria-label="Talk to Jarvis" onClick={() => setTalk({ auto: true })}><IconMic size={30} /></button>
            <button aria-current={tab === 'learning' ? 'page' : undefined} onClick={() => open('learning')}><IconBook />Work</button>
            <button aria-current={tab === 'settings' || tab === 'admin' || tab === 'audit' ? 'page' : undefined} onClick={() => open('settings')}>
              <IconMe />Me{isAdmin && pending > 0 && <span className="badge">{pending}</span>}
            </button>
          </div>
        </nav>
        {talk && <Talk autoRecord={talk.auto} hasAI={me.llm} onKeySaved={() => { reloadMe(); }} onClose={() => setTalk(null)} onChanged={changed} />}
      </div>
    </div>
  );
}
