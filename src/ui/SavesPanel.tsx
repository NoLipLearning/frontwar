import { locale } from './lang/language';
import { askConfirm } from './confirm';
import { useEffect, useRef, useState } from 'react';
import { dateFromHour, formatDate } from '../sim';
import { t } from './lang/en';
import { st } from './lang/setup.en';
import { GAME_VERSION, RULES_FINGERPRINT } from '../game/version';
import { SAVE_NAME_LENGTH, deleteSave, listSaves, renameSave, type SaveEntry } from './saveStore';

type Listed = Omit<SaveEntry, 'text' | 'stats' | 'replay'>;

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
  /** The game on screen is an ironman game: one save, no names, no file. */
  ironman: boolean;
}

/** The save library: every save kept in this browser, newest first, with its country, game date and version. */
export function SavesPanel({ names, onSave, onOpen, onClose, online, onExport, onImport, ironman }: Props) {
  const [saves, setSaves] = useState<Listed[] | null>(null);
  const [name, setName] = useState('');
  const [problem, setProblem] = useState('');
  /** The column the list is ordered by (a second press turns it round). The default is newest first. */
  const [order, setOrder] = useState<{ by: 'name' | 'country' | 'hour' | 'savedAt' | 'game'; down: boolean }>({ by: 'savedAt', down: true });
  const [renaming, setRenaming] = useState<{ id: string; text: string } | null>(null);
  const refresh = () => listSaves().then(setSaves).catch(() => { setSaves([]); setProblem(t('saves.noLibrary')); });
  useEffect(() => { void refresh(); }, []);
  const saveNow = () => { void onSave(name.trim()).then((ok) => { setProblem(ok ? '' : t('saves.failed')); setName(''); void refresh(); }); };
  // Enter and clicking away both keep a new name; Escape leaves the old one.
  const dropRename = useRef(false);
  const keepRename = () => {
    if (renaming && !dropRename.current) void renameSave(renaming.id, renaming.text).then(refresh);
    dropRename.current = true;
    setRenaming(null);
  };
  const when = (ms: number) => new Date(ms).toLocaleString(locale());
  return (
    <div className="overlay" role="dialog" aria-label={t('saves.title')} data-testid="saves">
      <section className="panel start-panel">
        <h1>{t('saves.title')}</h1>
        <p className="hint">{t('saves.why')}</p>
        {ironman && <p className="hint" data-testid="saves-ironman">{st('saves.ironman')}</p>}
        <div className="build">
          <input disabled={ironman} title={ironman ? st('saves.ironman') : ''} value={name} placeholder={t('saves.namePlaceholder')} aria-label={t('saves.name')} maxLength={SAVE_NAME_LENGTH} onChange={(e) => setName(e.target.value)} data-testid="save-name"
            onKeyDown={(e) => { if (e.key === 'Enter') saveNow(); else if (e.key === 'Escape') onClose(); }} />
          <button className="primary" data-testid="save-now" onClick={saveNow}>{t('saves.saveNow')}</button>
        </div>
        {problem && <p className="bad">{problem}</p>}
        {saves === null ? <p className="muted">{t('saves.loading')}</p> : saves.length === 0 ? <p className="muted">{t('saves.none')}</p> : (
          <table className="ledger plain" data-testid="save-list">
            <thead>
              <tr>
                {([['name', 'saves.colName'], ['country', 'saves.colCountry'], ['hour', 'saves.colGameDate'], ['savedAt', 'saves.colSaved'], ['game', 'saves.colVersion']] as const).map(([by, key]) => (
                  <th key={by} aria-sort={order.by === by ? (order.down ? 'descending' : 'ascending') : 'none'}>
                    <button className={`link${order.by === by ? ' active' : ''}`} title={t('saves.sortWhy')} onClick={() => setOrder({ by, down: order.by === by ? !order.down : by !== 'name' && by !== 'country' })}>{t(key)}</button>
                  </th>
                ))}
                <th />
              </tr>
            </thead>
            <tbody>
              {[...saves].sort((a, b) => {
                const x = order.by === 'name' ? a.name : order.by === 'country' ? (names[a.country] ?? a.country) : a[order.by];
                const y = order.by === 'name' ? b.name : order.by === 'country' ? (names[b.country] ?? b.country) : b[order.by];
                const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'en');
                return (order.down ? -c : c) || (a.id < b.id ? -1 : 1);
              }).map((s) => {
                const other = s.game !== GAME_VERSION ? t('saves.otherVersion', { version: s.game, now: GAME_VERSION }) : s.rules !== RULES_FINGERPRINT ? t('saves.otherRules') : '';
                return (
                  <tr key={s.id}>
                    <td>
                      {renaming?.id === s.id ? (
                        <input autoFocus value={renaming.text} aria-label={t('saves.rename')} data-testid="save-rename" maxLength={SAVE_NAME_LENGTH}
                          onChange={(e) => setRenaming({ id: s.id, text: e.target.value })}
                          onBlur={keepRename}
                          onKeyDown={(e) => { if (e.key === 'Enter') keepRename(); else if (e.key === 'Escape') { dropRename.current = true; setRenaming(null); } }} />
                      ) : (
                        <span title={s.kind === 'ironman' ? '' : t('saves.renameWhy')} className="save-label" onDoubleClick={() => { if (s.kind === 'ironman') return; dropRename.current = false; setRenaming({ id: s.id, text: s.name }); }}>{s.name || (s.kind === 'ironman' ? st('rules.ironman') : t(`saves.kind.${s.kind}`))}</span>
                      )}
                    </td>
                    <td>{names[s.country] ?? (s.country || t('saves.watching'))}</td>
                    <td>{formatDate(dateFromHour(s.hour))}</td>
                    <td>{when(s.savedAt)}</td>
                    <td className={other ? 'bad' : ''} title={other || t('saves.sameVersion')}>{s.game}{other ? ' !' : ''}</td>
                    <td>
                      <button disabled={online} title={online ? t('app.notInMultiplayer') : ''} onClick={() => onOpen(s.id)}>{t('saves.open')}</button>
                      <button className="danger" onClick={() => askConfirm(t('confirm.deleteSave'), () => { void deleteSave(s.id).then(refresh); })}>{t('saves.delete')}</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        <div className="build">
          <button disabled={ironman} title={ironman ? st('saves.ironman') : t('app.saveFileWhy')} data-testid="save-file" onClick={onExport}>{t('app.saveFile')}</button>
          <button disabled={online} title={online ? t('app.notInMultiplayer') : ''} data-testid="load-file" onClick={onImport}>{t('app.loadFile')}</button>
          <button onClick={onClose}>{t('saves.close')}</button>
        </div>
      </section>
    </div>
  );
}
