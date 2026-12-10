import { useEffect, useState } from 'react';
import { wt } from './lang/war.en';
import { DEFAULT_KEYS, KEY_ACTIONS, keyLabel, settings, useSettings, type KeyAction } from './settings';

/** Keys, autosave and pausing on events. Kept in this browser, not in the save. */
export function SettingsPanel({ onClose }: { onClose: () => void }) {
  const s = useSettings();
  const [binding, setBinding] = useState<KeyAction | ''>('');
  useEffect(() => {
    if (binding === '') return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.code !== 'Escape') {
        // A key does one thing: whatever had it before swaps with this action.
        const keys = { ...s.keys };
        const other = KEY_ACTIONS.find((a) => a !== binding && keys[a] === e.code);
        if (other) keys[other] = keys[binding];
        keys[binding] = e.code;
        settings.update({ keys });
      }
      setBinding('');
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [binding, s.keys]);
  return (
    <div className="overlay" role="dialog" aria-label={wt('settings.title')} data-testid="settings">
      <section className="panel start-panel">
        <h1>{wt('settings.title')}</h1>
        <h2>{wt('settings.keys')}</h2>
        <p className="hint">{wt('settings.keysWhy')}</p>
        <div className="key-grid">
          {KEY_ACTIONS.map((action) => (
            <label key={action}>
              <span>{wt(`key.${action}`)}</span>
              <button className={binding === action ? 'active' : ''} data-testid={`key-${action}`} onClick={() => setBinding(action)}>{binding === action ? wt('settings.press') : keyLabel(s.keys[action])}</button>
            </label>
          ))}
        </div>
        <button onClick={() => settings.update({ keys: DEFAULT_KEYS })}>{wt('settings.reset')}</button>
        <h2>{wt('settings.autosave')}</h2>
        <select value={s.autosaveDays} title={wt('settings.autosaveWhy')} data-testid="autosave" onChange={(e) => settings.update({ autosaveDays: Number(e.target.value) })}>
          {[0, 30, 90, 365].map((n) => <option key={n} value={n}>{wt(`settings.autosave.${n}`)}</option>)}
        </select>
        <label className="tick">
          <input type="checkbox" checked={s.pauseOnEvent} onChange={(e) => settings.update({ pauseOnEvent: e.target.checked })} />
          <span>{wt('settings.pauseOnEvent')}</span>
        </label>
        <p className="hint">{wt('settings.sound')}</p>
        <div className="build"><button className="primary" data-testid="settings-close" onClick={onClose}>{wt('settings.close')}</button></div>
      </section>
    </div>
  );
}
