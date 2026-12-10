import { locale } from './lang/language';
import { useEffect, useState } from 'react';
import { dateFromHour, formatDate } from '../sim';
import { t } from './lang/en';
import { GAME_VERSION, RULES_FINGERPRINT } from '../game/version';
import { deleteSave, listSaves, type SaveEntry } from './saveStore';

type Listed = Omit<SaveEntry, 'text' | 'stats'>;

interface Props {
  /** Country names by ID, for the list. */
  names: Record<string, string>;
  onSave: (name: string) => Promise<boolean>;
  onOpen: (id: string) => void;
  onClose: () => void;
  online: boolean;
  /** Downloads the game as a file. */
  onExport: () => void;
  /** Opens a save file from this computer. */
  onImport: () => void;
}

/** The save library: every save kept in this browser, newest first, with its country, game date and version. */
export function SavesPanel({ names, onSave, onOpen, onClose, online, onExport, onImport }: Props) {
  const [saves, setSaves] = useState<Listed[] | null>(null);
  const [name, setName] = useState('');
  const [problem, setProblem] = useState('');
  const refresh = () => listSaves().then(setSaves).catch(() => { setSaves([]); setProblem(t('saves.noLibrary')); });
  useEffect(() => { void refresh(); }, []);
  const when = (ms: number) => new Date(ms).toLocaleString(locale());
  return (
    <div className="overlay" role="dialog" aria-label={t('saves.title')} data-testid="saves">
      <section className="panel start-panel">
        <h1>{t('saves.title')}</h1>
        <p className="hint">{t('saves.why')}</p>
        <div className="build">
          <input value={name} placeholder={t('saves.namePlaceholder')} aria-label={t('saves.name')} onChange={(e) => setName(e.target.value)} data-testid="save-name" />
          <button className="primary" data-testid="save-now" onClick={() => { void onSave(name.trim()).then((ok) => { setProblem(ok ? '' : t('saves.failed')); setName(''); void refresh(); }); }}>{t('saves.saveNow')}</button>
        </div>
        {problem && <p className="bad">{problem}</p>}
        {saves === null ? <p className="muted">{t('saves.loading')}</p> : saves.length === 0 ? <p className="muted">{t('saves.none')}</p> : (
          <table className="ledger plain" data-testid="save-list">
            <thead>
              <tr><th>{t('saves.colName')}</th><th>{t('saves.colCountry')}</th><th>{t('saves.colGameDate')}</th><th>{t('saves.colSaved')}</th><th>{t('saves.colVersion')}</th><th /></tr>
            </thead>
            <tbody>
              {saves.map((s) => {
                const other = s.game !== GAME_VERSION ? t('saves.otherVersion', { version: s.game, now: GAME_VERSION }) : s.rules !== RULES_FINGERPRINT ? t('saves.otherRules') : '';
                return (
                  <tr key={s.id}>
                    <td>{s.name || t(`saves.kind.${s.kind}`)}</td>
                    <td>{names[s.country] ?? (s.country || t('saves.watching'))}</td>
                    <td>{formatDate(dateFromHour(s.hour))}</td>
                    <td>{when(s.savedAt)}</td>
                    <td className={other ? 'bad' : ''} title={other || t('saves.sameVersion')}>{s.game}{other ? ' !' : ''}</td>
                    <td>
                      <button disabled={online} title={online ? t('app.notInMultiplayer') : ''} onClick={() => onOpen(s.id)}>{t('saves.open')}</button>
                      <button className="danger" onClick={() => { void deleteSave(s.id).then(refresh); }}>{t('saves.delete')}</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        <div className="build">
          <button title={t('app.saveFileWhy')} data-testid="save-file" onClick={onExport}>{t('app.saveFile')}</button>
          <button disabled={online} title={online ? t('app.notInMultiplayer') : ''} data-testid="load-file" onClick={onImport}>{t('app.loadFile')}</button>
          <button onClick={onClose}>{t('saves.close')}</button>
        </div>
      </section>
    </div>
  );
}
