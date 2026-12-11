import { useEffect, useState } from 'react';
import { isNative } from '../notify';
import { applyUpdate, checkForUpdate, snooze, Update } from '../updates';
import { IconPhone, IconSpark, IconX } from './icons';

/** Shows "Update available" when a newer Android build or web version is published. */
export function UpdateBanner({ checkKey }: { checkKey: number }) {
  const [u, setU] = useState<Update | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let alive = true;
    const run = () => checkForUpdate().then((x) => { if (alive) setU(x); }).catch(() => {});
    run();
    const t = setInterval(run, 30 * 60 * 1000);
    return () => { alive = false; clearInterval(t); };
  }, [checkKey]);

  if (!u) return null;
  const mb = u.kind === 'android' && u.size ? ` (${(u.size / 1048576).toFixed(1)} MB)` : '';

  return (
    <div className="update" role="status">
      <div className="update-row">
        <span className="update-ic"><IconSpark /></span>
        <div className="grow">
          <b>{u.kind === 'android' ? 'Update available' : 'A new version of Jarvis is ready'}</b>
          <div className="muted">
            {u.kind === 'android' ? `${u.name}${mb}. Your data stays as it is.` : 'Reload to get it. You stay logged in.'}
            {u.kind === 'android' && u.notes && <> <button className="linkbtn" onClick={() => setOpen((v) => !v)}>{open ? 'Hide' : "What's new"}</button></>}
          </div>
        </div>
        <button className="fact-x" aria-label="Later" onClick={() => { snooze(u); setU(null); }}><IconX size={18} /></button>
      </div>
      {open && u.kind === 'android' && <pre className="update-notes">{u.notes}</pre>}
      <button className="btn primary wide" style={{ marginTop: 10 }} onClick={() => applyUpdate(u)}>
        {u.kind === 'android' ? <><IconPhone /> Download update</> : 'Reload now'}
      </button>
      {u.kind === 'android' && isNative() && <p className="muted update-hint">Android will ask to install it over the current app. Allow it once if asked.</p>}
    </div>
  );
}
