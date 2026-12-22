import { brief3Or } from './brief3';
import { useRef, useState } from 'react';
import { STAT_KEYS, factionOf, measureCountries, type GameState } from '../sim';
import { Flag } from './Flag';
import { ideologyName } from './PoliticsPanel';
import { Portrait } from './Portrait';
import { t } from './lang/en';
import { num } from './lang/language';
import { setupText, st } from './lang/setup.en';
import { wt } from './lang/war.en';
import { effectiveSkin, settings, skinFolder, useSkinned } from './settings';

/** The countries offered as big buttons. Every other country is in the list below them. */
const MAJORS = ['DEU', 'GBR', 'FRA', 'SUN', 'USA', 'ITA', 'JPN'];

/** How hard each country with a description is to play (`country.level.<level>`). The rest are 'steady'. */
export const COUNTRY_LEVELS: Record<string, 'gentle' | 'steady' | 'hard' | 'veryHard'> = {
  DEU: 'gentle', USA: 'gentle', GBR: 'steady', SUN: 'steady', ITA: 'steady', JPN: 'steady', FRA: 'hard', POL: 'veryHard', CHN: 'veryHard', ESP: 'hard',
  TUR: 'gentle', YUG: 'hard', ROU: 'steady', BGR: 'steady', GRC: 'hard', HUN: 'steady', CAN: 'gentle', AUS: 'gentle', NZL: 'gentle', ZAF: 'gentle',
};

/** Years offered for the end of the game. 2100 is the standard: no early end. */
export const END_YEARS = [1948, 1950, 1955, 1965, 2100];

/** The rules picked on the start screen. */
export interface GameSetup {
  difficulty: string;
  computer: string;
  ironman: boolean;
  agendas: 'historical' | 'free';
  /** How the computer plays: follows history or pursues its own interests. */
  play: 'historical' | 'free';
  endYear: number;
}

interface Props {
  countries: { id: string; name: string }[];
  /** The game as it stands on the first day, for each country's facts. */
  state: GameState;
  /** Which Agenda tree each country with its own (or a shared one) uses. */
  agendaTrees: Record<string, string>;
  colourOf: (id: string) => readonly [number, number, number] | undefined;
  /** The country of the saved game in this browser, or '' when there is none. */
  saved: string;
  onNew: (country: string, watch: boolean, year: number, setup: GameSetup) => void;
  /** Difficulty levels and what each changes for the player's country, in thousandths. */
  difficulties: Record<string, Partial<Record<string, number>>>;
  /** The computer's strength: levels and what each gives the great powers it plays. */
  computerLevels: Record<string, Partial<Record<string, number>>>;
  onContinue: () => void;
  /** Opens a save file's text. Returns why it could not be opened, or '' when it was. */
  onFile: (text: string) => string;
  onSettings: () => void;
  onMultiplayer: () => void;
}

/** What the card says about a country: its description, or the general one. */
export function countryAbout(id: string, name: string): string {
  return setupText[`country.about.${id}`] ? st(`country.about.${id}`) : st('country.about.generic', { name });
}

/** A country's card: its drawn flag, who rules it, how big it is and what playing it is like. */
function CountryCard({ id, name, state, agendaTrees, colourOf, year }: { id: string; name: string; state: GameState; agendaTrees: Record<string, string>; colourOf: Props['colourOf']; year: number }) {
  const politics = state.politics[id];
  const row = measureCountries(state)[id];
  const stat = (key: (typeof STAT_KEYS)[number]) => row?.[STAT_KEYS.indexOf(key)] ?? 0;
  const faction = factionOf(state, id);
  const tree = agendaTrees[id];
  const level = COUNTRY_LEVELS[id] ?? 'steady';
  return (
    <div className="country-card" data-testid="country-card">
      <div className="country-card-head">
        <Flag id={id} colour={colourOf(id)} className="country-card-flag" />
        <div>
          <strong className="country-card-name">{name}</strong>
          <span className={`chip level-${level}`} data-testid="country-level">{st('country.level')}: {st(`country.level.${level}`)}</span>
        </div>
      </div>
      <p className="country-about" data-testid="country-about">{countryAbout(id, name)}</p>
      {politics && (
        <div className="country-leader">
          <Portrait name={politics.headOfGovernment} small role="politician" />
          <span>{politics.headOfGovernment || t('politics.newGovernment')} <small className="muted">{ideologyName(politics.ideology)}</small></span>
        </div>
      )}
      <dl className="country-facts" title={st('country.facts.why')}>
        <div><dt>{st('country.facts.people')}</dt><dd>{st('country.millions', { n: num((politics?.populationThousands ?? 0) / 1000, 1) })}</dd></div>
        <div><dt>{st('country.facts.factories')}</dt><dd>{num(stat('workshops'))} + {num(stat('arsenals'))}</dd></div>
        <div><dt>{st('country.facts.formations')}</dt><dd>{num(stat('formations'))}</dd></div>
        <div><dt>{st('country.facts.warships')}</dt><dd>{num(stat('warships'))}</dd></div>
        <div><dt>{st('country.facts.aircraft')}</dt><dd>{num(stat('aircraft'))}</dd></div>
        <div><dt>{st('country.facts.faction')}</dt><dd>{faction ? faction.name : st('country.facts.noFaction')}</dd></div>
        <div><dt>{st('country.facts.agenda')}</dt><dd>{st(tree === id || (id.endsWith('_R') && tree) ? 'country.agenda.own' : tree ? 'country.agenda.shared' : 'country.agenda.generic')}</dd></div>
      </dl>
      {year === 1939 && <p className="hint">{st('country.note1939')}</p>}
    </div>
  );
}

/** The loading picture (art brief 3) of each great power's 1936 start. */
const LOADING: Record<string, string> = { DEU: 'germany', GBR: 'united-kingdom', FRA: 'france', SUN: 'soviet-union', USA: 'united-states', ITA: 'italy', JPN: 'japan' };

/** The first screen: pick a country and the rules and start, carry on a saved game, or open a save file. */
export function StartScreen({ countries, state, agendaTrees, colourOf, saved, difficulties, computerLevels, onNew, onContinue, onFile, onSettings, onMultiplayer }: Props) {
  const [country, setCountry] = useState('DEU');
  const [problem, setProblem] = useState('');
  const [year, setYear] = useState(1936);
  const [difficulty, setDifficulty] = useState('normal');
  const [computer, setComputer] = useState('normal');
  const [ironman, setIronman] = useState(false);
  const [agendas, setAgendas] = useState<'historical' | 'free'>('historical');
  const [play, setPlay] = useState<'historical' | 'free'>('historical');
  const [endYear, setEndYear] = useState(2100);
  const describe = (mods: Partial<Record<string, number>>) => Object.entries(mods).map(([k, v]) => wt(`difficulty.part.${k}`, { n: `${v! > 0 ? '+' : ''}${k === 'dailyMandateMilli' ? v! / 1000 : v! / 10}` }));
  const parts = describe(difficulties[difficulty] ?? {});
  const computerParts = describe(computerLevels[computer] ?? {});
  const skinned = useSkinned();
  const file = useRef<HTMLInputElement>(null);
  const byName = [...countries].sort((a, b) => a.name.localeCompare(b.name, 'en') || (a.id < b.id ? -1 : 1));
  const nameOf = (id: string) => countries.find((c) => c.id === id)?.name ?? id;
  const setup: GameSetup = { difficulty, computer, ironman, agendas, play, endYear };
  return (
    <div className="overlay start" style={{ backgroundImage: `linear-gradient(rgba(10, 13, 17, 0.35), rgba(10, 13, 17, 0.75)), url(${brief3Or([year === 1939 ? 'loading-the-1939-start' : `loading-${LOADING[country] ?? ''}-1936`], `${import.meta.env.BASE_URL}art/title/title.webp`)})` }} role="dialog" aria-label={t('start.title')} data-testid="start-screen">
      {skinned && <img className="start-logo" src={`${skinFolder(effectiveSkin(settings.get()))}ui-logo.png`} alt="" aria-hidden="true" />}
      <section className="panel start-panel start-wide">
        <h1 className={skinned ? 'sr-only' : undefined}>{t('start.title')}</h1>
        <p className="muted">{t('start.subtitle')}</p>
        <div className="start-columns">
          <div className="start-column">
            <h2>{t('start.pick')}</h2>
            <div className="build start-majors">
              {MAJORS.filter((id) => countries.some((c) => c.id === id)).map((id) => (
                <button key={id} className={country === id ? 'active' : ''} onClick={() => setCountry(id)} data-testid={`start-${id}`}><Flag id={id} colour={colourOf(id)} className="button-flag" />{nameOf(id)}</button>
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
            <h2 title={st('rules.why')}>{st('start.rules')}</h2>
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
            <label className="play-as" title={st('rules.playWhy')}>
              {st('rules.play')}
              <select value={play} onChange={(e) => setPlay(e.target.value as 'historical' | 'free')} data-testid="start-play">
                <option value="historical">{st('rules.play.historical')}</option>
                <option value="free">{st('rules.play.free')}</option>
              </select>
            </label>
            <label className="play-as" title={st('rules.agendasWhy')}>
              {st('rules.agendas')}
              <select value={agendas} onChange={(e) => setAgendas(e.target.value as 'historical' | 'free')} data-testid="start-agendas">
                <option value="historical">{st('rules.agendas.historical')}</option>
                <option value="free">{st('rules.agendas.free')}</option>
              </select>
            </label>
            <label className="play-as" title={st('rules.endYearWhy')}>
              {st('rules.endYear')}
              <select value={endYear} onChange={(e) => setEndYear(Number(e.target.value))} data-testid="start-end-year">
                {END_YEARS.map((y) => <option key={y} value={y}>{y === 2100 ? st('rules.endYear.open') : st('rules.endYear.year', { year: y })}</option>)}
              </select>
            </label>
            <label className="play-as" title={st('rules.ironmanWhy')}>
              {st('rules.ironman')}
              <input type="checkbox" checked={ironman} onChange={(e) => setIronman(e.target.checked)} data-testid="start-ironman" />
            </label>
            <p className="hint" data-testid="computer-why">{wt('computer.why', { text: computerParts.length > 0 ? computerParts.join(', ') : wt('difficulty.none') })}</p>
            <p className="hint" data-testid="difficulty-why">{wt('difficulty.why', { text: parts.length > 0 ? parts.join(', ') : wt('difficulty.none') })}{year === 1939 ? ` ${wt('start.1939Why')}` : ''}</p>
            {ironman && <p className="hint" data-testid="ironman-why">{st('rules.ironmanWhy')}</p>}
          </div>
          <div className="start-column">
            <h2>{st('start.country')}</h2>
            <CountryCard id={country} name={nameOf(country)} state={state} agendaTrees={agendaTrees} colourOf={colourOf} year={year} />
            <div className="build start-actions">
              <button className="primary" onClick={() => onNew(country, false, year, setup)} data-testid="start-new">{t('start.new', { name: nameOf(country) })}</button>
              <button disabled={ironman} onClick={() => onNew(country, true, year, { ...setup, difficulty: 'normal', ironman: false })} title={t('start.watchWhy')} data-testid="start-watch">{t('start.watch')}</button>
            </div>
            <h2>{t('start.carryOn')}</h2>
            <div className="build">
              <button disabled={saved === ''} title={saved === '' ? t('app.noSave') : ''} onClick={onContinue} data-testid="start-continue">
                {saved === '' ? t('start.continueNone') : t('start.continue', { name: nameOf(saved) })}
              </button>
              <button onClick={() => file.current?.click()} data-testid="start-file">{t('start.file')}</button>
              <button onClick={onMultiplayer} data-testid="start-multiplayer">{t('start.multiplayer')}</button>
              <button onClick={onSettings} data-testid="start-settings">{wt('settings.open')}</button>
              <input
                ref={file}
                type="file"
                accept=".json,application/json"
                hidden
                onChange={(e) => {
                  const picked = e.target.files?.[0];
                  e.target.value = '';
                  if (!picked) return;
                  picked.text().then((text) => setProblem(onFile(text)));
                }}
              />
            </div>
            {problem !== '' && <p className="bad" data-testid="start-problem">{problem}</p>}
            <p className="hint">{t('start.hint')}</p>
          </div>
        </div>
      </section>
    </div>
  );
}
