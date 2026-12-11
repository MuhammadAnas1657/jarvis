import { ReactNode, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { IconX } from './icons';

export function Sheet({ title, onClose, children, footer }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  // Rendered into <body> so no animated/transformed parent can trap its fixed position.
  return createPortal(
    <>
      <div className="scrim" onClick={onClose} />
      <section className="sheet" role="dialog" aria-modal="true" aria-label={title}>
        <div className="sheet-grip" />
        <div className="sheet-head">
          <h2>{title}</h2>
          <button className="iconbtn" onClick={onClose} aria-label="Close"><IconX size={20} /></button>
        </div>
        <div className="sheet-body">{children}</div>
        {footer}
      </section>
    </>,
    document.body,
  );
}
