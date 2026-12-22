import { dateFromHour, formatDate, optionsOf, type Command, type CommandResult, type GameState } from '../sim';
import { st } from './lang/setup.en';
import { wt } from './lang/war.en';
import { END_YEARS } from './StartScreen';

/** The rules a game was started with, to read during play. They cannot be changed once the clock has run. */
export function GameRulesPanel({ state, player, onClose }: { state: GameState; player: string; onClose: () => void }) {
  const rules = optionsOf(state);
  const mine = state.handicaps?.[player]?.level;
  // The computer's strength is the level given to the great powers it plays: the first one found that is not the player's.
  const theirs = Object.entries(state.handicaps ?? {}).find(([id]) => id !== player)?.[1].level;
  const level = (id: string | undefined) => (id ? wt(`difficulty.${id}`) : wt('difficulty.normal'));
  const rows: [string, string, string][] = [
    [st('rules.start'), formatDate(dateFromHour(state.startHour ?? 0)), ''],
    [st('rules.difficulty'), level(mine), ''],
    [st('rules.computer'), level(theirs), ''],
    [st('rules.ironman'), st(rules.ironman ? 'rules.ironman.on' : 'rules.ironman.off'), st('rules.ironmanWhy')],
    [st('rules.play'), st(`rules.play.${rules.computer}`), st('rules.playWhy')],
    [st('rules.agendas'), st(`rules.agendas.${rules.agendas}`), st('rules.agendasWhy')],
    [st('rules.endYear'), rules.endYear === 2100 ? st('rules.endYear.open') : st('rules.endYear.year', { year: rules.endYear }), st('rules.endYearWhy')],
  ];
  return (
    <div className="overlay" role="dialog" aria-label={st('rules.title')} data-testid="game-rules">
      <section className="panel start-panel">
        <h1>{st('rules.title')}</h1>
        <p className="hint">{st('rules.why')}</p>
        <dl className="country-facts rules-list">
          {rows.map(([label, value, why]) => (
            <div key={label} title={why || undefined}><dt>{label}</dt><dd>{value}</dd></div>
          ))}
        </dl>
        <div className="build"><button className="primary" data-testid="game-rules-close" onClick={onClose}>{st('rules.close')}</button></div>
      </section>
    </div>
  );
}

/** The host's choice of rules in a multiplayer lobby, set on the game that is about to start. */
export function LobbyRules({ state, country, issue, host }: { state: GameState; country: string; issue: (command: Command) => CommandResult; host: boolean }) {
  const rules = optionsOf(state);
  const startYear = dateFromHour(state.hour).year;
  const set = (change: Partial<{ agendas: 'historical' | 'free'; computer: 'historical' | 'free'; endYear: number }>) => {
    const next = { ...rules, ...change };
    issue({ type: 'game.setOptions', country, ironman: false, agendas: next.agendas, computer: next.computer, endYear: next.endYear, ...(next.agendas === 'free' || next.computer === 'free' ? { luck: Date.now() % 1_000_000_000 } : {}) });
  };
  return (
    <div className="lobby-rules" data-testid="lobby-rules">
      <h3 title={st('rules.mpWhy')}>{st('rules.title')}</h3>
      <label className="play-as" title={st('rules.playWhy')}>
        {st('rules.play')}
        <select disabled={!host} title={host ? '' : wt('why.hostOnly')} value={rules.computer} onChange={(e) => set({ computer: e.target.value as 'historical' | 'free' })} data-testid="lobby-play">
          <option value="historical">{st('rules.play.historical')}</option>
          <option value="free">{st('rules.play.free')}</option>
        </select>
      </label>
      <label className="play-as" title={st('rules.agendasWhy')}>
        {st('rules.agendas')}
        <select disabled={!host} title={host ? '' : wt('why.hostOnly')} value={rules.agendas} onChange={(e) => set({ agendas: e.target.value as 'historical' | 'free' })} data-testid="lobby-agendas">
          <option value="historical">{st('rules.agendas.historical')}</option>
          <option value="free">{st('rules.agendas.free')}</option>
        </select>
      </label>
      <label className="play-as" title={st('rules.endYearWhy')}>
        {st('rules.endYear')}
        <select disabled={!host} title={host ? '' : wt('why.hostOnly')} value={rules.endYear} onChange={(e) => set({ endYear: Number(e.target.value) })} data-testid="lobby-end-year">
          {END_YEARS.filter((y) => y > startYear).map((y) => <option key={y} value={y}>{y === 2100 ? st('rules.endYear.open') : st('rules.endYear.year', { year: y })}</option>)}
        </select>
      </label>
      {!host && <p className="hint">{st('rules.hostOnly')}</p>}
    </div>
  );
}
