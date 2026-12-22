import { useEffect, useState } from 'react';
import { t } from './lang/en';

interface Ask { text: string; yes: string; onYes: () => void }
let current: Ask | null = null;
const listeners = new Set<() => void>();
const publish = () => listeners.forEach((l) => l());

/** Asks "are you sure?" before something that cannot be undone. The game's own box, not the browser's. */
export function askConfirm(text: string, onYes: () => void, yes: string = t('confirm.yes')): void {
  current = { text, yes, onYes };
  publish();
}

/** True while the box is up: the game's keys wait for it. */
export const confirming = () => current !== null;

/** The box itself: put one in the app. Enter says yes, Escape says no. */
export function ConfirmHost() {
  const [, tick] = useState(0);
  useEffect(() => {
    const l = () => tick((n) => n + 1);
    listeners.add(l);
    return () => { listeners.delete(l); };
  }, []);
  useEffect(() => {
    if (!current) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape') { e.stopImmediatePropagation(); e.preventDefault(); current = null; publish(); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });
  if (!current) return null;
  const ask = current;
  const close = () => { current = null; publish(); };
  return (
    <div className="confirm-back" role="presentation" onClick={close}>
      <div className="confirm-box panel" role="alertdialog" aria-modal="true" aria-label={ask.text} data-testid="confirm" onClick={(e) => e.stopPropagation()}>
        <p>{ask.text}</p>
        <div className="confirm-actions">
          <button autoFocus data-testid="confirm-no" onClick={close}>{t('confirm.no')}</button>
          <button className="danger" data-testid="confirm-yes" onClick={() => { close(); ask.onYes(); }}>{ask.yes}</button>
        </div>
      </div>
    </div>
  );
}
