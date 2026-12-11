import { useEffect, useRef, useState } from 'react';
import { AgentReply, api, Message, Proposal } from '../api';
import { Proposals } from '../ui/Proposals';
import { Sheet } from '../ui/Sheet';
import { IconMic, IconSend, IconStop } from '../ui/icons';
import { Recorder, startRecording } from '../voice';

type Line = { id: string; role: 'user' | 'assistant' | 'note'; text: string };

const STARTERS: Record<string, string[]> = {
  default: ['Aaj ka plan kya hai?', 'Kal subah 9 baje dentist', 'Is hafte gym ke liye time nikalo'],
  nightly_review: ['Aaj office aur gym dono ho gaye', 'Aaj kuch khaas nahi hua', 'Kal ka sab se zaroori kaam?'],
  weekly_review: ['Is hafte kaisa raha?', 'Agle hafte ke 3 goals'],
};

export function Talk({ onClose, onChanged, autoRecord, mode }: { onClose: () => void; onChanged: () => void; autoRecord?: boolean; mode?: string }) {
  const [lines, setLines] = useState<Line[]>([]);
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [rec, setRec] = useState<Recorder | null>(null);
  const [level, setLevel] = useState(0);
  const [secs, setSecs] = useState(0);
  const end = useRef<HTMLDivElement>(null);
  const started = useRef(false);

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
      if (a.tool === 'remember') push('note', 'Yaad rakh liya');
      if (a.tool === 'log_journal') push('note', 'Journal mein likh diya');
      if (a.tool === 'mark_block_done') push('note', 'Routine block done mark ho gaya');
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
      push('note', `Mic nahi chala: ${(e as Error).message}. Settings mein mic permission dein, ya type kar dein.`);
    }
  };
  const stopRec = async () => {
    if (!rec) return;
    const r = rec;
    setRec(null);
    const blob = await r.stop();
    if (blob.size < 1500) { push('note', 'Recording bohat chhoti thi — mic dabaye rakhein aur bolein.'); return; }
    push('user', '🎙️ …');
    setBusy(true);
    try { handle(await api.voice(blob)); } catch (e) {
      setLines((l) => l.map((x, i) => (i === l.length - 1 && x.text === '🎙️ …' ? { ...x, text: '🎙️ Awaaz bheji' } : x)));
      push('note', (e as Error).message);
    } finally { setBusy(false); }
  };

  useEffect(() => {
    if (autoRecord && !started.current) { started.current = true; startRec(); }
    return () => { rec?.cancel(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const starters = STARTERS[mode ?? 'default'] ?? STARTERS.default;

  return (
    <Sheet
      title={mode === 'nightly_review' ? 'Raat ka review' : 'Bolo'}
      onClose={() => { rec?.cancel(); onClose(); }}
      footer={
        <div className="talk-bar">
          <textarea rows={1} value={text} placeholder={rec ? `Sun raha hoon… ${secs}s` : 'Likho ya mic dabao'} disabled={!!rec}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(text); } }} aria-label="Message" />
          {text.trim() && !rec ? (
            <button className="rec" onClick={() => send(text)} disabled={busy} aria-label="Bhejo"><IconSend /></button>
          ) : (
            <button className={`rec ${rec ? 'live' : ''}`} onClick={rec ? stopRec : startRec} disabled={busy} aria-label={rec ? 'Recording roko aur bhejo' : 'Bol kar batao'}>
              {rec && <span className="ring" style={{ transform: `scale(${1 + level * 0.5})` }} />}
              {rec ? <IconStop /> : <IconMic size={26} />}
            </button>
          )}
        </div>
      }
    >
      <div className="chat" aria-live="polite">
        {lines.length === 0 && !busy && (
          <>
            <p className="hint">Roman Urdu ya English, jaise marzi bolo.</p>
            <div className="chips">{starters.map((s) => <button key={s} className="chip" onClick={() => send(s)}>{s}</button>)}</div>
          </>
        )}
        {lines.map((l) => <div key={l.id} className={`msg ${l.role}`}>{l.text}</div>)}
        {busy && <div className="msg note">Jarvis soch raha hai…</div>}
      </div>
      <Proposals items={proposals} onDone={() => { api.today().then((d) => setProposals(d.proposals)).catch(() => {}); onChanged(); }} />
      <div ref={end} />
    </Sheet>
  );
}
