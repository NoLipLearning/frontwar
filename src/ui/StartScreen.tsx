import { useRef, useState } from 'react';
import { t } from './lang/en';
import { wt } from './lang/war.en';
import { effectiveSkin, settings, skinFolder, useSkinned } from './settings';

/** The countries offered as big buttons. Every other country is in the list below them. */
const MAJORS = ['DEU', 'GBR', 'FRA', 'SUN', 'USA', 'ITA', 'JPN'];

interface Props {
  countries: { id: string; name: string }[];
  /** The country of the saved game in this browser, or '' when there is none. */
  saved: string;
  onNew: (country: string, watch: boolean, year: number, difficulty: string, computer: string) => void;
  /** Difficulty levels and what each changes for the player's country, in thousandths. */
  difficulties: Record<string, Partial<Record<string, number>>>;
  /** The computer's strength: levels and what each gives the great powers it plays. */
  computerLevels: Record<string, Partial<Record<string, number>>>;
  onContinue: () => void;
  /** Opens a save file's text. False when it is not a FrontWar save. */
  onFile: (text: string) => boolean;
  onMultiplayer: () => void;
}

/** The first screen: pick a country and start, carry on a saved game, or open a save file. */
export function StartScreen({ countries, saved, difficulties, computerLevels, onNew, onContinue, onFile, onMultiplayer }: Props) {
  const [country, setCountry] = useState('DEU');
  const [problem, setProblem] = useState('');
  const [year, setYear] = useState(1936);
  const [difficulty, setDifficulty] = useState('normal');
  const [computer, setComputer] = useState('normal');
  const describe = (mods: Partial<Record<string, number>>) => Object.entries(mods).map(([k, v]) => wt(`difficulty.part.${k}`, { n: `${v! > 0 ? '+' : ''}${k === 'dailyMandateMilli' ? v! / 1000 : v! / 10}` }));
  const parts = describe(difficulties[difficulty] ?? {});
  const computerParts = describe(computerLevels[computer] ?? {});
  const skinned = useSkinned();
  const file = useRef<HTMLInputElement>(null);
  const byName = [...countries].sort((a, b) => a.name.localeCompare(b.name, 'en') || (a.id < b.id ? -1 : 1));
  const nameOf = (id: string) => countries.find((c) => c.id === id)?.name ?? id;
  return (
    <div className="overlay start" style={{ backgroundImage: `linear-gradient(rgba(10, 13, 17, 0.35), rgba(10, 13, 17, 0.75)), url(${import.meta.env.BASE_URL}art/title/title.webp)` }} role="dialog" aria-label={t('start.title')} data-testid="start-screen">
      {skinned && <img className="start-logo" src={`${skinFolder(effectiveSkin(settings.get()))}ui-logo.png`} alt="" aria-hidden="true" />}
      <section className="panel start-panel">
        <h1 className={skinned ? 'sr-only' : undefined}>{t('start.title')}</h1>
        <p className="muted">{t('start.subtitle')}</p>
        <h2>{t('start.pick')}</h2>
        <div className="build start-majors">
          {MAJORS.filter((id) => countries.some((c) => c.id === id)).map((id) => (
            <button key={id} className={country === id ? 'active' : ''} onClick={() => setCountry(id)} data-testid={`start-${id}`}>{nameOf(id)}</button>
          ))}
        </div>
        <label className="play-as">
          {t('start.other')}
          <select value={country} onChange={(e) => setCountry(e.target.value)} data-testid="start-country">
            {byName.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <label className="play-as" title={wt('start.1939Why')}>
          {wt('start.when')}
          <select value={year} onChange={(e) => setYear(Number(e.target.value))} data-testid="start-year">
            <option value={1936}>{wt('start.1936')}</option>
            <option value={1939}>{wt('start.1939')}</option>
          </select>
        </label>
        <label className="play-as">
          {wt('start.difficulty')}
          <select value={difficulty} onChange={(e) => setDifficulty(e.target.value)} data-testid="start-difficulty">
            {Object.keys(difficulties).map((id) => <option key={id} value={id}>{wt(`difficulty.${id}`)}</option>)}
          </select>
        </label>
        {Object.keys(computerLevels).length > 1 && (
          <label className="play-as">
            {wt('start.computer')}
            <select value={computer} onChange={(e) => setComputer(e.target.value)} data-testid="start-computer">
              {Object.keys(computerLevels).map((id) => <option key={id} value={id}>{wt(`difficulty.${id}`)}</option>)}
            </select>
          </label>
        )}
        <p className="hint" data-testid="computer-why">{wt('computer.why', { text: computerParts.length > 0 ? computerParts.join(', ') : wt('difficulty.none') })}</p>
        <p className="hint" data-testid="difficulty-why">{wt('difficulty.why', { text: parts.length > 0 ? parts.join(', ') : wt('difficulty.none') })}{year === 1939 ? ` ${wt('start.1939Why')}` : ''}</p>
        <div className="build">
          <button className="primary" onClick={() => onNew(country, false, year, difficulty, computer)} data-testid="start-new">{t('start.new', { name: nameOf(country) })}</button>
          <button onClick={() => onNew(country, true, year, 'normal', computer)} title={t('start.watchWhy')} data-testid="start-watch">{t('start.watch')}</button>
        </div>
        <h2>{t('start.carryOn')}</h2>
        <div className="build">
          <button disabled={saved === ''} title={saved === '' ? t('app.noSave') : ''} onClick={onContinue} data-testid="start-continue">
            {saved === '' ? t('start.continueNone') : t('start.continue', { name: nameOf(saved) })}
          </button>
          <button onClick={() => file.current?.click()} data-testid="start-file">{t('start.file')}</button>
          <button onClick={onMultiplayer}>{t('start.multiplayer')}</button>
          <input
            ref={file}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={(e) => {
              const picked = e.target.files?.[0];
              e.target.value = '';
              if (!picked) return;
              picked.text().then((text) => setProblem(onFile(text) ? '' : t('start.badFile')));
            }}
          />
        </div>
        {problem !== '' && <p className="bad" data-testid="start-problem">{problem}</p>}
        <p className="hint">{t('start.hint')}</p>
      </section>
    </div>
  );
}
