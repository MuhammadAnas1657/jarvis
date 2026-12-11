import { useEffect, useState } from 'react';
import { api } from '../api';
import { THEMES } from '../theme';
import { IconBook, IconCheck, IconMic, IconMoon, IconPhone, IconWeek, Logo } from '../ui/icons';
import { ampm, fmt, skyAt, toMin } from '../time';

const DEMO = [
  { start: '07:00', end: '08:00', title: 'Fajr, walk, breakfast', kind: 'block', done: true },
  { start: '09:00', end: '17:00', title: 'Office', kind: 'block', done: true },
  { start: '18:30', end: '19:00', title: 'Call Ammi', kind: 'task' },
  { start: '21:00', end: '21:45', title: 'React: understand useEffect', kind: 'learn' },
  { start: '22:30', end: '22:40', title: 'Nightly audit', kind: 'audit' },
];
const HEADLINE = ['Your', 'day,', 'on', 'your', 'terms.'];

function DemoDay() {
  return (
    <div className="l-phone" aria-label="Example of a day in Jarvis">
      <p className="d">Friday</p>
      <p className="s">Good evening, 11 December</p>
      <div className="timeline" style={{ marginTop: 8 }}>
        {DEMO.map((r, i) => {
          const [c1] = skyAt(toMin(r.start));
          const [c2] = skyAt(toMin(r.end));
          const delay = { animationDelay: `${0.9 + i * 0.16}s` };
          return (
            <div key={r.start} style={{ display: 'contents' }}>
              {i === 2 && (
                <div style={{ gridColumn: '1 / -1', display: 'grid', gridTemplateColumns: '52px 10px 1fr', columnGap: 12, alignItems: 'center', margin: '-6px 0 14px' }}>
                  <span className="tl-row num" style={{ ...delay, textAlign: 'right', font: '700 13px var(--display)', color: 'var(--saffron-ink)', background: 'var(--saffron)', borderRadius: 6, padding: '2px 5px', justifySelf: 'end' }}>6:12</span>
                  <span />
                  <span className="now-line" />
                </div>
              )}
              <div className="tl-time tl-row" style={delay}>{fmt(r.start)}<small>{ampm(r.start)}</small></div>
              <div className="tl-sky tl-row" style={{ ...delay, background: `linear-gradient(${c1}, ${c2})` }} />
              <div className="tl-item tl-row" style={{ ...delay, minHeight: 48, paddingBottom: 16 }}>
                <p className="blk-title" style={{ fontSize: 16, display: 'flex', alignItems: 'center', gap: 6 }}>
                  {r.kind === 'task' && <span className="tag-task">Task</span>}
                  {r.kind === 'learn' && <span className="tag-task">Learn</span>}
                  <span style={r.done ? { textDecoration: 'line-through', color: 'var(--moss)' } : undefined}>{r.title}</span>
                  {r.done && <span className="check on" style={{ width: 22, height: 22, marginLeft: 'auto' }}><IconCheck size={12} /></span>}
                </p>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

const FEATURES = [
  { icon: <IconWeek />, title: 'Routine and on-time reminders', text: 'Set up your weekly structure once. Your phone reminds you 10 minutes before every block, even offline.' },
  { icon: <IconMic />, title: 'Just say it', text: 'Speak in Urdu, Roman Urdu or English: "kal subah 9 baje dentist". Jarvis works out the time and asks before it saves anything.' },
  { icon: <IconMoon />, title: 'Nightly audit', text: 'Two minutes every night: what got done, what slipped, what moves to tomorrow. Scores and streaks show how your week is going.' },
  { icon: <IconBook />, title: 'Learning roadmaps', text: 'Add what you want to learn. Jarvis orders the topics, breaks each into steps, and reminds you of the next one every day.' },
];

export function Landing({ go }: { go: (to: 'login' | 'signup') => void }) {
  const [apk, setApk] = useState<string | null>(null);
  useEffect(() => { api.appInfo().then((i) => setApk(i.apk_url)).catch(() => {}); }, []);

  return (
    <div className="landing">
      <header className="l-head">
        <div className="l-brand"><Logo size={34} animate /> Jarvis</div>
        <div className="row">
          <button className="btn ghost" onClick={() => go('login')}>Log in</button>
          <button className="btn primary" onClick={() => go('signup')}>Sign up</button>
        </div>
      </header>

      <section className="l-hero">
        <div>
          <h1 className="display">
            {HEADLINE.map((w, i) => <span key={i}><span className="w" style={{ animationDelay: `${0.15 + i * 0.08}s` }}>{w}</span>{' '}</span>)}
          </h1>
          <p className="lead fade" style={{ animationDelay: '.6s' }}>Jarvis keeps your routine, reminds you on time, reviews your day with you every night, and walks you through what you want to learn, one step at a time.</p>
          <div className="row fade" style={{ animationDelay: '.75s' }}>
            <button className="btn primary big" onClick={() => go('signup')}>Create a free account</button>
            {apk && <a className="btn big" href={apk}><IconPhone /> Android app</a>}
          </div>
        </div>
        <DemoDay />
      </section>

      <section className="l-sec">
        <h2>A companion that takes your routine seriously</h2>
        <div className="l-feats">
          {FEATURES.map((f) => (
            <div className="l-feat" key={f.title}><div className="fi">{f.icon}</div><h3>{f.title}</h3><p>{f.text}</p></div>
          ))}
        </div>
      </section>

      <section className="l-sec">
        <h2>How to get started</h2>
        <ol className="l-steps">
          <li><b>Create an account</b>Email and password. Your account opens after a quick review.</li>
          <li><b>Describe your week</b>Wake and sleep times, university or office days, goals, and what you want to learn.</li>
          <li><b>Use it on your phone</b>Download the Android app, log in, and turn on reminders.</li>
        </ol>
      </section>

      <section className="l-sec">
        <h2>Make it yours</h2>
        <div className="l-themes">
          {THEMES.map((t) => (
            <div key={t.id} className="swatch" aria-label={`${t.label} theme`}>
              <div className="sw-top" style={{ background: t.bg }}>
                <i style={{ height: 40, background: t.accent }} /><i style={{ height: 26, background: t.done }} /><i style={{ height: 34, background: t.ink }} />
              </div>
              <div className="sw-name">{t.label}</div>
            </div>
          ))}
        </div>
      </section>

      <section className="l-sec">
        <div className="l-dl">
          <h2 style={{ margin: 0 }}>Best on Android</h2>
          <div className="row" style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            {apk && <a className="btn accent big" href={apk}><IconPhone /> Download the APK</a>}
            <button className="btn big" onClick={() => go('login')}>Log in on the web</button>
          </div>
        </div>
      </section>

      <footer className="l-foot">Jarvis. Your data stays in your own account.</footer>
    </div>
  );
}
