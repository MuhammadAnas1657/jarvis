import { Browser } from '@capacitor/browser';
import { useState } from 'react';
import { isNative } from '../notify';
import { api } from '../api';
import { useToast } from './toast';

/** Paste a Groq key. Used in Settings → AI and right inside Talk when voice has no key. */
export function GroqKeyForm({ active, onSaved }: { active: boolean; onSaved: () => void }) {
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const save = async () => {
    setBusy(true);
    try { await api.setGroqKey(key.trim()); setKey(''); toast('Key saved. Voice is on.'); onSaved(); }
    catch (e) { toast((e as Error).message); }
    finally { setBusy(false); }
  };
  return (
    <div className="keyform">
      <ol className="steps-list">
        <li>Open <a href="https://console.groq.com/keys" target="_blank" rel="noreferrer"
          onClick={(e) => { if (isNative()) { e.preventDefault(); Browser.open({ url: 'https://console.groq.com/keys' }); } }}>console.groq.com/keys</a> and sign in (it's free).</li>
        <li>Tap <b>Create API Key</b>, give it any name, and copy the key (it starts with <code>gsk_</code>).</li>
        <li>Paste it here and tap <b>Save key</b>.</li>
      </ol>
      <div className="keyrow">
        <input className="input" type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)}
          placeholder={active ? 'Paste a new key to replace it' : 'gsk_…'} aria-label="Groq API key" />
        <button className="btn primary" disabled={busy || key.trim().length < 20} onClick={save}>{busy ? 'Checking…' : 'Save key'}</button>
      </div>
      <p className="muted small-note">The key is checked with Groq, then stored encrypted. Only your account uses it.</p>
    </div>
  );
}
