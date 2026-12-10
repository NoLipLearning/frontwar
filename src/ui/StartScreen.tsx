import { useRef, useState } from 'react';
import { t } from './lang/en';

/** The countries offered as big buttons. Every other country is in the list below them. */
const MAJORS = ['DEU', 'GBR', 'FRA', 'SUN', 'USA', 'ITA', 'JPN'];

interface Props {
  countries: { id: string; name: string }[];
  /** The country of the saved game in this browser, or '' when there is none. */
  saved: string;
  onNew: (country: string, watch: boolean) => void;
  onContinue: () => void;
  /** Opens a save file's text. False when it is not a FrontWar save. */
  onFile: (text: string) => boolean;
  onMultiplayer: () => void;
}

/** The first screen: pick a country and start, carry on a saved game, or open a save file. */
export function StartScreen({ countries, saved, onNew, onContinue, onFile, onMultiplayer }: Props) {
  const [country, setCountry] = useState('DEU');
  const [problem, setProblem] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const byName = [...countries].sort((a, b) => a.name.localeCompare(b.name, 'en') || (a.id < b.id ? -1 : 1));
  const nameOf = (id: string) => countries.find((c) => c.id === id)?.name ?? id;
  return (
    <div className="overlay start" role="dialog" aria-label={t('start.title')} data-testid="start-screen">
      <section className="panel start-panel">
        <h1>{t('start.title')}</h1>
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
        <div className="build">
          <button className="primary" onClick={() => onNew(country, false)} data-testid="start-new">{t('start.new', { name: nameOf(country) })}</button>
          <button onClick={() => onNew(country, true)} title={t('start.watchWhy')} data-testid="start-watch">{t('start.watch')}</button>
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
