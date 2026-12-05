import { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';

// QRAlalay's branded dialog, replacing the browser's alert() and confirm().
// The browser's own location permission prompt is not replaced.
//
// - Focus moves to the title when it opens and returns to the opener on close.
// - Tab stays inside the dialog; the rest of the page is inert meanwhile.
// - Esc and the text button always choose the safe option (`onCancel`).
// - A destructive confirm is a red button, whatever the illustration colour.
const TONES = {
  blue: { band: '#087DB8', wave: '#7CC2E8', soft: '#E7F3FA' },
  grey: { band: '#8A979F', wave: '#C9D1D6', soft: '#EEF0F1' },
  yellow: { band: '#FFBE28', wave: '#FFE29A', soft: '#FFF5D9' },
  red: { band: '#F45C59', wave: '#F9B3B1', soft: '#FCE4E2' },
};

const ART = {
  live: (
    <>
      <path d="M32 6a16 16 0 00-16 16c0 12 16 32 16 32s16-20 16-32A16 16 0 0032 6z" fill="#FFFFFF" stroke="#087DB8" strokeWidth="3" />
      <circle cx="32" cy="22" r="6" fill="#087DB8" />
      <path d="M50 10a14 14 0 010 20M55 5a21 21 0 010 30" fill="none" stroke="#5BA83A" strokeWidth="3" strokeLinecap="round" />
    </>
  ),
  stop: (
    <>
      <path d="M32 6a16 16 0 00-16 16c0 12 16 32 16 32s16-20 16-32A16 16 0 0032 6z" fill="#FFFFFF" stroke="#53616A" strokeWidth="3" />
      <rect x="26" y="16" width="12" height="12" rx="2" fill="#53616A" />
    </>
  ),
  cancel: (
    <>
      <path d="M10 14h36a4 4 0 014 4v20a4 4 0 01-4 4H26l-10 8v-8h-6a4 4 0 01-4-4V18a4 4 0 014-4z" fill="#FFFFFF" stroke="#C99400" strokeWidth="3" strokeLinejoin="round" />
      <circle cx="48" cy="44" r="10" fill="#FCE4E2" stroke="#F45C59" strokeWidth="3" />
      <path d="M44.5 40.5l7 7M51.5 40.5l-7 7" stroke="#A83232" strokeWidth="3" strokeLinecap="round" />
    </>
  ),
  blocked: (
    <>
      <path d="M32 6a16 16 0 00-16 16c0 12 16 32 16 32s16-20 16-32A16 16 0 0032 6z" fill="#FFFFFF" stroke="#F45C59" strokeWidth="3" />
      <path d="M32 15v9M32 29v.5" stroke="#A83232" strokeWidth="3.6" strokeLinecap="round" />
    </>
  ),
};

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export default function Dialog({
  open, tone = 'blue', art = 'live', title, children,
  confirmLabel, onConfirm, cancelLabel, onCancel,
  destructive = false, busy = false,
}) {
  const id = useId();
  const panel = useRef(null);
  const heading = useRef(null);
  const opener = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    opener.current = document.activeElement;
    const root = document.getElementById('root');
    root?.setAttribute('inert', '');
    root?.setAttribute('aria-hidden', 'true');
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    heading.current?.focus();
    return () => {
      root?.removeAttribute('inert');
      root?.removeAttribute('aria-hidden');
      document.body.style.overflow = previousOverflow;
      if (opener.current?.isConnected) opener.current.focus();
    };
  }, [open]);

  if (!open) return null;

  function onKeyDown(event) {
    if (event.key === 'Escape') {
      event.preventDefault();
      if (!busy) onCancel?.();
      return;
    }
    if (event.key !== 'Tab') return;
    const items = [...panel.current.querySelectorAll(FOCUSABLE)];
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (event.shiftKey && (document.activeElement === first || document.activeElement === heading.current)) {
      event.preventDefault(); last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault(); first.focus();
    }
  }

  const colours = TONES[tone] || TONES.blue;
  return createPortal(
    <div className="dialog-backdrop">
      <div
        ref={panel}
        className="dialog"
        role={destructive ? 'alertdialog' : 'dialog'}
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-body`}
        onKeyDown={onKeyDown}
      >
        <div className="dialog__band" style={{ background: colours.band }} aria-hidden="true">
          <svg viewBox="0 0 400 44" preserveAspectRatio="none" className="dialog__wave">
            <path d="M0 14C60 6 120 6 190 16S320 30 400 12V44H0Z" fill={colours.wave} opacity="0.7" />
            <path d="M0 24C70 14 130 14 200 24S330 36 400 22V44H0Z" fill="#FAF6EF" />
          </svg>
        </div>
        <div className="dialog__art" style={{ background: colours.soft }} aria-hidden="true">
          <svg width="52" height="52" viewBox="0 0 64 64">{ART[art]}</svg>
        </div>
        <div className="dialog__content">
          <h2 id={`${id}-title`} ref={heading} tabIndex={-1} className="dialog__title">{title}</h2>
          <div id={`${id}-body`} className="dialog__body">{children}</div>
          <button
            type="button"
            className={`button ${destructive ? 'button--danger' : tone === 'grey' ? 'button--dark' : 'button--primary'} dialog__confirm`}
            onClick={onConfirm}
            disabled={busy}
            aria-busy={busy || undefined}
          >
            {confirmLabel}
          </button>
          <button type="button" className="dialog__cancel" onClick={onCancel} disabled={busy}>{cancelLabel}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
