import { useEffect, useRef, useState } from 'react';
import { AgentReply, api, Message, Proposal } from '../api';
import { GroqKeyForm } from '../ui/GroqKeyForm';
import { Proposals } from '../ui/Proposals';
import { Sheet } from '../ui/Sheet';
import { IconMic, IconSend, IconStop } from '../ui/icons';
import { Recorder, startRecording } from '../voice';

type Line = { id: string; role: 'user' | 'assistant' | 'note'; text: string };

const STARTERS: Record<string, string[]> = {
  default: ["What's my plan today?", 'Kal subah 9 baje dentist', 'Find time for the gym this week'],
  nightly_review: ['Office and gym both done today', 'Nothing special today', "What's most important tomorrow?"],
  weekly_review: ['How did this week go?', 'Three goals for next week'],
};

export function Talk({ onClose, onChanged, autoRecord, mode, hasAI = true, onKeySaved }: { onClose: () => void; onChanged: () => void; autoRecord?: boolean; mode?: string; hasAI?: boolean; onKeySaved?: () => void }) {
  const [lines, setLines] = useState<Line[]>([]);
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [rec, setRec] = useState<Recorder | null>(null);
  const [level, setLevel] = useState(0);
  const [secs, setSecs] = useState(0);
  const end = useRef<HTMLDivElement>(null);
  const started = useRef(false);
  const [needKey, setNeedKey] = useState(!hasAI);
  useEffect(() => setNeedKey(!hasAI), [hasAI]);

  useEffect(() => {
    api.messages().then(({ messages }) =>
      setLines(messages.slice(-8).map((m: Message) => ({ id: m.id, role: m.role, text: m.content }))),
    ).catch(() => {});
    api.today().then((d) => setProposals(d.proposals)).catch(() => {});
  }, []);
  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [lines, proposals, busy]);

  useEffect(() => {
    if (!rec) return;
    let raf = 0;
    const t0 = Date.now();
    const tick = () => { setLevel(rec.level()); setSecs(Math.floor((Date.now() - t0) / 1000)); raf = requestAnimationFrame(tick); };
    tick();
    const limit = setTimeout(() => stopRec(), 120000);
    return () => { cancelAnimationFrame(raf); clearTimeout(limit); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rec]);

  const push = (role: Line['role'], t: string) => setLines((l) => [...l, { id: `${Date.now()}${Math.random()}`, role, text: t }]);

  const handle = (r: AgentReply) => {
    if (r.transcript) setLines((l) => l.map((x, i) => (i === l.length - 1 && x.role === 'user' && x.text === '🎙️ …' ? { ...x, text: r.transcript! } : x)));
    push('assistant', r.reply);
    for (const a of r.actions ?? []) {
      if (a.tool === 'remember') push('note', 'Remembered');
      if (a.tool === 'log_journal') push('note', 'Saved to your journal');
      if (a.tool === 'mark_block_done') push('note', 'Routine block marked done');
    }
    if (r.proposals.length) setProposals((p) => [...p, ...r.proposals.filter((x) => !p.some((y) => y.id === x.id))]);
    if ((r.actions ?? []).length) onChanged();
  };

  const send = async (msg: string) => {
    const m = msg.trim();
    if (!m || busy) return;
    setText('');
    push('user', m);
    setBusy(true);
    try { handle(await api.agent(m)); } catch (e) { push('note', (e as Error).message); } finally { setBusy(false); }
  };

  const startRec = async () => {
    try { setRec(await startRecording()); } catch (e) {
      push('note', `Microphone didn't start: ${(e as Error).message}. Allow microphone access in settings, or type instead.`);
    }
  };
  const stopRec = async () => {
    if (!rec) return;
    const r = rec;
    setRec(null);
    const blob = await r.stop();
    if (blob.size < 1500) { push('note', 'That recording was too short. Speak a little longer.'); return; }
    push('user', '🎙️ …');
    setBusy(true);
    try { handle(await api.voice(blob)); } catch (e) {
      setLines((l) => l.map((x, i) => (i === l.length - 1 && x.text === '🎙️ …' ? { ...x, text: '🎙️ Voice message' } : x)));
      if (/groq key/i.test((e as Error).message)) setNeedKey(true);
      else push('note', (e as Error).message);
    } finally { setBusy(false); }
  };

  useEffect(() => {
    if (autoRecord && hasAI && !started.current) { started.current = true; startRec(); }
    return () => { rec?.cancel(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const starters = STARTERS[mode ?? 'default'] ?? STARTERS.default;

  return (
    <Sheet
      title={mode === 'nightly_review' ? 'Nightly review' : 'Talk to Jarvis'}
      onClose={() => { rec?.cancel(); onClose(); }}
      footer={
        <div className="talk-bar">
          {rec && <div className="levels" aria-hidden>{[0.5, 0.8, 1, 0.7, 0.45].map((k, i) => <i key={i} style={{ height: `${6 + level * 16 * k}px` }} />)}</div>}
          <textarea rows={1} value={text} placeholder={rec ? `Listening… ${secs}s` : 'Type or tap the mic'} disabled={!!rec}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(text); } }} aria-label="Message" />
          {text.trim() && !rec ? (
            <button className="rec" onClick={() => send(text)} disabled={busy} aria-label="Send"><IconSend /></button>
          ) : (
            <button className={`rec ${rec ? 'live' : ''}`} onClick={rec ? stopRec : startRec} disabled={busy} aria-label={rec ? 'Stop and send' : 'Speak'}>
              {rec && <span className="ring" style={{ transform: `scale(${1 + level * 0.5})` }} />}
              {rec ? <IconStop /> : <IconMic size={26} />}
            </button>
          )}
        </div>
      }
    >
      {needKey && (
        <div className="talk-key">
          <h3>Turn on voice</h3>
          <p className="muted" style={{ marginTop: 0 }}>Jarvis needs a free Groq key to understand your voice. It takes a minute, once. Until then you can type simple things like "gym tomorrow at 5".</p>
          <GroqKeyForm active={false} onSaved={() => { setNeedKey(false); onKeySaved?.(); }} />
        </div>
      )}
      <div className="chat" aria-live="polite">
        {lines.length === 0 && !busy && (
          <>
            <p className="hint">Speak or type in English, Urdu or Roman Urdu. Jarvis replies in English.</p>
            <div className="chips">{starters.map((s) => <button key={s} className="chip" onClick={() => send(s)}>{s}</button>)}</div>
          </>
        )}
        {lines.map((l) => <div key={l.id} className={`msg ${l.role}`}>{l.text}</div>)}
        {busy && <div className="msg note typing" aria-label="Jarvis is thinking"><span /><span /><span /></div>}
      </div>
      <Proposals items={proposals} onDone={() => { api.today().then((d) => setProposals(d.proposals)).catch(() => {}); onChanged(); }} />
      <div ref={end} />
    </Sheet>
  );
}
