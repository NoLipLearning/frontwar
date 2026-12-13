import { useEffect, useState } from 'react';
import { wt } from './lang/war.en';
import { LANGUAGES } from './lang/language';
import { MODS_IN_USE } from '../game/setup';
import { st } from './lang/setup.en';
import { askConfirm } from './confirm';
import { t } from './lang/en';
import { DEFAULT_KEYS, KEY_ACTIONS, NEWS_GROUPS, NEWS_MODES, SKINS, TEXT_SIZES, UI_SCALES, type NewsMode, keyLabel, settings, useSettings, type KeyAction } from './settings';

/** Keys, autosave and pausing on events. Kept in this browser, not in the save. */
export function SettingsPanel({ onClose, onMods }: { onClose: () => void; onMods: () => void }) {
  const s = useSettings();
  const [binding, setBinding] = useState<KeyAction | ''>('');
  const [note, setNote] = useState('');
  useEffect(() => {
    if (binding === '') return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      // Digits, arrows, Page keys and Escape keep their fixed jobs (speed, map, groups).
      if (/^(Digit|Arrow|Page|Numpad)|^Escape$/.test(e.code)) { setBinding(''); return; }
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
        <h2>{wt('settings.all')}</h2>
        <p className="hint">{wt('settings.allWhy')}</p>
        <div className="build">
          <button data-testid="settings-reset-all" onClick={() => askConfirm(wt('settings.resetAllAsk'), () => { settings.resetAll(); setNote(wt('settings.resetDone')); })}>{wt('settings.resetAll')}</button>
          <button data-testid="settings-export" onClick={() => {
            const link = document.createElement('a');
            link.href = URL.createObjectURL(new Blob([settings.exportText()], { type: 'application/json' }));
            link.download = 'frontwar-settings.json';
            link.click();
            URL.revokeObjectURL(link.href);
          }}>{wt('settings.export')}</button>
          <label className="button" data-testid="settings-import-label">
            {wt('settings.import')}
            <input type="file" accept=".json,application/json" hidden data-testid="settings-import" onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void file.text().then((text) => setNote(settings.importText(text) ? wt('settings.imported') : wt('settings.importFailed')));
            }} />
          </label>
        </div>
        {note && <p className="hint" role="status">{note}</p>}
        <h2>{wt('settings.autosave')}</h2>
        <select value={s.autosaveDays} title={wt('settings.autosaveWhy')} data-testid="autosave" onChange={(e) => settings.update({ autosaveDays: Number(e.target.value) })}>
          {[0, 30, 90, 365].map((n) => <option key={n} value={n}>{wt(`settings.autosave.${n}`)}</option>)}
        </select>
        <label className="tick">
          <input type="checkbox" checked={s.pauseOnEvent} onChange={(e) => settings.update({ pauseOnEvent: e.target.checked })} />
          <span>{wt('settings.pauseOnEvent')}</span>
        </label>
        <label className="tick" title={wt('settings.pauseOnWarWhy')}>
          <input type="checkbox" data-testid="pause-on-war" checked={s.pauseOnWar} onChange={(e) => settings.update({ pauseOnWar: e.target.checked })} />
          <span>{wt('settings.pauseOnWar')}</span>
        </label>
        <label className="tick" title={wt('settings.pauseOnBattleWhy')}>
          <input type="checkbox" data-testid="pause-on-battle" checked={s.pauseOnBattle} onChange={(e) => settings.update({ pauseOnBattle: e.target.checked })} />
          <span>{wt('settings.pauseOnBattle')}</span>
        </label>
        <h2>{wt('settings.look')}</h2>
        <label className="tick">
          <span>{wt('settings.textSize')}</span>
          <select value={s.textSize} title={wt('settings.textSizeWhy')} data-testid="text-size" onChange={(e) => settings.update({ textSize: Number(e.target.value) })}>
            {TEXT_SIZES.map((n) => <option key={n} value={n}>{n}%</option>)}
          </select>
        </label>
        <label className="tick">
          <span>{st('settings.uiScale')}</span>
          <select value={s.uiScale} title={st('settings.uiScaleWhy')} data-testid="ui-scale" onChange={(e) => settings.update({ uiScale: Number(e.target.value) })}>
            {UI_SCALES.map((n) => <option key={n} value={n}>{n}%</option>)}
          </select>
        </label>
        <label className="tick" title={st('settings.nightMapWhy')}>
          <input type="checkbox" checked={s.nightMap} data-testid="night-map" onChange={(e) => settings.update({ nightMap: e.target.checked })} />
          <span>{st('settings.nightMap')}</span>
        </label>
        <label className="tick" title={st('settings.colourBlindWhy')}>
          <input type="checkbox" checked={s.colourBlind} data-testid="colour-blind" onChange={(e) => settings.update({ colourBlind: e.target.checked })} />
          <span>{st('settings.colourBlind')}</span>
        </label>
        <label className="tick">
          <input type="checkbox" checked={s.highContrast} data-testid="high-contrast" onChange={(e) => settings.update({ highContrast: e.target.checked })} />
          <span>{wt('settings.highContrast')}</span>
        </label>
        <label className="tick" title={wt('settings.dragSelectsWhy')}>
          <input type="checkbox" data-testid="drag-selects" checked={s.dragSelects} onChange={(e) => settings.update({ dragSelects: e.target.checked })} />
          <span>{wt('settings.dragSelects')}</span>
        </label>
        <label className="tick" title={wt('settings.edgeScrollWhy')}>
          <input type="checkbox" data-testid="edge-scroll" checked={s.edgeScroll} onChange={(e) => settings.update({ edgeScroll: e.target.checked })} />
          <span>{wt('settings.edgeScroll')}</span>
        </label>
        <label className="tick" title={wt('settings.calmWhy')}>
          <input type="checkbox" checked={s.calm} data-testid="calm" onChange={(e) => settings.update({ calm: e.target.checked })} />
          <span>{wt('settings.calm')}</span>
        </label>
        <label className="tick">
          <span>{wt('settings.skin')}</span>
          <select value={s.skin} title={wt('settings.skinWhy')} data-testid="skin" onChange={(e) => settings.update({ skin: e.target.value })}>
            {SKINS.map((id) => <option key={id} value={id}>{wt(`settings.skin.${id}`)}</option>)}
          </select>
        </label>
        <label className="tick">
          <span>{wt('settings.language')}</span>
          <select value={s.language} title={wt('settings.languageWhy')} data-testid="language" onChange={(e) => settings.update({ language: e.target.value })}>
            {Object.values(LANGUAGES).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </label>
        <h2 title={st('news.why')}>{st('settings.news')}</h2>
        <p className="hint">{st('news.why')}</p>
        {NEWS_GROUPS.map((group) => (
          <label key={group} className="tick">
            <span>{st(`news.group.${group}`)}</span>
            <select value={s.news[group]} data-testid={`settings-news-${group}`} onChange={(e) => settings.update({ news: { ...s.news, [group]: e.target.value as NewsMode } })}>
              {NEWS_MODES.map((mode) => <option key={mode} value={mode}>{st(`news.mode.${mode}`)}</option>)}
            </select>
          </label>
        ))}
        <p className="hint">{wt('settings.sound')}</p>
        <button data-testid="mods-open" title={wt('settings.modsWhy', { n: MODS_IN_USE.length })} onClick={onMods}>{wt('settings.mods')}{MODS_IN_USE.length > 0 ? ` (${MODS_IN_USE.length})` : ''}</button>
        <div className="build"><button className="primary" data-testid="settings-close" onClick={onClose}>{wt('settings.close')}</button></div>
      </section>
    </div>
  );
}
