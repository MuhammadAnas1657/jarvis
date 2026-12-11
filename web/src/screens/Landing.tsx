import { useEffect, useState } from 'react';
import { api } from '../api';
import { THEMES } from '../theme';
import { IconPhone, Mark } from '../ui/icons';
import { ampm, fmt, skyAt, toMin } from '../time';

const DEMO = [
  { start: '07:00', end: '08:00', title: 'Fajr, walk, nashta', kind: 'block' },
  { start: '09:00', end: '17:00', title: 'Office', kind: 'block', done: true },
  { start: '18:30', end: '19:00', title: 'Ammi ko call', kind: 'task' },
  { start: '21:00', end: '21:45', title: 'React: useEffect samjho', kind: 'learn' },
  { start: '22:30', end: '22:40', title: 'Raat ka audit', kind: 'audit' },
];

function DemoDay() {
  return (
    <div className="l-phone" aria-label="App ki misaal: ek din ki timeline">
      <p className="d">Friday</p>
      <p className="s">Shaam ho gayi, 11 December</p>
      <div className="timeline" style={{ marginTop: 8 }}>
        {DEMO.map((r) => {
          const [c1] = skyAt(toMin(r.start));
          const [c2] = skyAt(toMin(r.end));
          return (
            <div key={r.start} style={{ display: 'contents' }}>
              <div className="tl-time">{fmt(r.start)}<small>{ampm(r.start)}</small></div>
              <div className="tl-sky" style={{ background: `linear-gradient(${c1}, ${c2})` }} />
              <div className="tl-item" style={{ minHeight: 48, paddingBottom: 16 }}>
                <p className="blk-title" style={{ fontSize: 16 }}>
                  {r.kind === 'task' && <span className="tag-task">Task</span>}
                  {r.kind === 'learn' && <span className="tag-task">Seekhna</span>}
                  <span style={r.done ? { textDecoration: 'line-through', color: 'var(--moss)' } : undefined}>{r.title}</span>
                </p>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function Landing({ go }: { go: (to: 'login' | 'signup') => void }) {
  const [apk, setApk] = useState<string | null>(null);
  useEffect(() => { api.appInfo().then((i) => setApk(i.apk_url)).catch(() => {}); }, []);

  return (
    <div className="landing">
      <header className="l-head">
        <div className="l-brand"><Mark className="" /> Jarvis</div>
        <div className="row">
          <button className="btn ghost" onClick={() => go('login')}>Login</button>
          <button className="btn primary" onClick={() => go('signup')}>Account banao</button>
        </div>
      </header>

      <section className="l-hero">
        <div>
          <h1 className="display">Aap ka din, aap ke qaabu mein.</h1>
          <p className="lead">Jarvis aap ki routine yaad rakhta hai, waqt par yaad dilata hai, raat ko hisaab leta hai, aur jo seekhna hai usay qadam ba qadam sikhata hai.</p>
          <div className="row">
            <button className="btn primary big" onClick={() => go('signup')}>Muft account banao</button>
            {apk && <a className="btn big" href={apk}><IconPhone /> Android app</a>}
          </div>
        </div>
        <DemoDay />
      </section>

      <section className="l-sec">
        <h2>Ek saathi jo aap ki routine ko sanjeedgi se leta hai</h2>
        <div className="l-feats">
          <div className="l-feat"><h3>Routine aur waqt par yaad-dihani</h3><p>Hafte ka fixed dhancha ek dafa banao. Har block se 10 minute pehle phone par reminder, internet na ho tab bhi.</p></div>
          <div className="l-feat"><h3>Bol kar kaam karwao</h3><p>"Kal subah 9 baje dentist" — Roman Urdu ya English mein bolo. Jarvis waqt khud samajhta hai aur pehle aap se poochta hai, phir save karta hai.</p></div>
          <div className="l-feat"><h3>Raat ka audit</h3><p>Har raat 2 minute: kya hua, kya aadha raha, kya kal par jayega. Score aur streak se pata chalta hai hafta kaisa ja raha hai.</p></div>
          <div className="l-feat"><h3>Seekhne ka roadmap</h3><p>Jo seekhna hai uske cards banao. Jarvis sahi tarteeb lagata hai, har card ka step-by-step raasta banata hai, aur roz ka agla step yaad dilata hai.</p></div>
        </div>
      </section>

      <section className="l-sec">
        <h2>Shuru kaise karein</h2>
        <ol className="l-steps">
          <li><b>Account banao</b>Email aur password. Account review ke baad khulta hai.</li>
          <li><b>Apna dhancha batao</b>Jaagne sone ka waqt, uni/office ke din, goals aur kya seekhna hai.</li>
          <li><b>Phone par chalao</b>Android app download karo, login karo, reminders on karo.</li>
        </ol>
      </section>

      <section className="l-sec">
        <h2>Apni marzi ka rang</h2>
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
          <h2 style={{ margin: 0 }}>Android par sab se behtar chalta hai</h2>
          <div className="row" style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            {apk && <a className="btn accent big" href={apk}><IconPhone /> APK download karo</a>}
            <button className="btn big" onClick={() => go('login')}>Web par login</button>
          </div>
        </div>
      </section>

      <footer className="l-foot">Jarvis. Aap ka data sirf aap ke account mein rehta hai.</footer>
    </div>
  );
}
