import type { ComponentProps } from 'react';
import { dateFromHour, formatDate, overlordOf, puppetsOf, standings, statesOf, type GameState, type LandData, } from '../sim';
import { STAT_KEYS, measureCountries, type StatKey, type StatsHistory } from '../sim/stats';
import { PEACE_RULES } from './useGame';
import { brief3Or } from './brief3';
import { Flag } from './Flag';
import { ordinal, t } from './lang/en';
import { st } from './lang/setup.en';
import { countryName } from './names';
import { num } from './lang/language';

/** Countries listed on the end screen before the player's own line is added below them. */
const LISTED = 8;

/** The day alone: nobody asks at what hour the game was won. */
const day = (hour: number) => formatDate(dateFromHour(hour)).replace(/^\d\d:\d\d, /, '');

/** Puts the keyboard on the button without scrolling the picture and the title out of view. */
const focusStill = (button: HTMLButtonElement | null) => button?.focus({ preventScroll: true });

interface Props {
  state: GameState;
  land: LandData;
  player: string;
  stats: StatsHistory;
  colourOf: ComponentProps<typeof Flag>['colour'] extends infer C ? (id: string) => C : never;
  onContinue: () => void;
  onReplay: () => void;
  onCharts: () => void;
}

/** How a game ended: who leads the world, where the player finished, and what their country was at the start and is now. */
export function EndScreen({ state, land, player, stats, colourOf, onContinue, onReplay, onCharts }: Props) {
  const o = state.outcome!;
  const name = (id: string) => countryName(state, id);
  const table = standings(state, land, PEACE_RULES).filter((s) => !overlordOf(state, s.country));
  // The outcome was settled when the game ended; the table is of the day the screen shows.
  const place = table.findIndex((s) => s.country === player) + 1;
  const lord = overlordOf(state, player);
  const won = o.country === player;
  const year = dateFromHour(o.hour).year;
  const title = won ? t('outcome.title.won') : place > 0 ? t('outcome.title.place', { name: name(player), place: ordinal(place), n: table.length }) : lord ? t('outcome.title.subject', { name: name(player), lord: name(lord) }) : t('outcome.title.other');
  const rows = stats.rows[player] ?? [];
  const first = rows.find((r) => r !== null) ?? undefined, last = measureCountries(state, land)[player];
  const figure = (key: StatKey, row: number[] | undefined) => row?.[STAT_KEYS.indexOf(key)] ?? 0;
  const since = stats.hours.length > 0 ? day(stats.hours[0]!) : '';
  const listed = table.slice(0, LISTED);
  const mine = place > LISTED ? table[place - 1] : undefined;
  const line = (s: (typeof table)[number], at: number) => (
    <tr key={s.country} className={s.country === player ? 'mine' : ''}>
      <td>{at}</td>
      <th><Flag id={s.country} colour={colourOf(s.country)} className="button-flag" /> {name(s.country)}</th>
      <td>{t('outcome.states', { n: statesOf(state, s.country).length })}</td>
      <td>{puppetsOf(state, s.country).length > 0 ? t('outcome.subjects', { n: puppetsOf(state, s.country).length }) : ''}</td>
      <td><strong>{t('peace.share', { percent: (s.shareMilli / 10).toFixed(1) })}</strong></td>
    </tr>
  );
  return (
    <div className="overlay peace-overlay" role="dialog" aria-modal="true" aria-label={title} data-testid="outcome" data-place={won ? 1 : place}>
      <section className="panel start-panel peace-card end-card">
        <img className="event-picture" alt="" src={brief3Or([o.kind === 'date' ? 'end-the-long-game-ends-in-2100' : won ? 'end-victory' : 'end-defeat'], `${import.meta.env.BASE_URL}art/events/event-${won ? 'peace' : o.kind === 'date' ? 'diplomacy' : 'surrender'}.webp`)} />
        <p className="muted">{t('outcome.when', { date: day(o.hour) })}</p>
        <h1>{title}</h1>
        <p>{o.kind === 'domination' ? t('outcome.domination', { name: name(o.country) }) : t('outcome.date', { year, name: name(o.country) })}</p>
        <h2 title={t('outcome.shareWhy')}>{t('peace.standings')}</h2>
        <table className="ledger plain" data-testid="outcome-table" title={t('outcome.shareWhy')}>
          <tbody>
            {listed.map((s, i) => line(s, i + 1))}
            {mine && line(mine, place)}
          </tbody>
        </table>
        {first && last && stats.hours[0] !== state.hour && (
          <>
            <h2>{t('outcome.yours', { name: name(player) })}</h2>
            <table className="ledger plain" data-testid="outcome-yours">
              <thead><tr><th /><td>{since}</td><td>{t('outcome.now')}</td></tr></thead>
              <tbody>
                {(['states', 'factories', 'formations', 'warships', 'aircraft'] as const).map((key) => (
                  <tr key={key}><th>{t(`outcome.figure.${key}`)}</th><td>{num(figure(key, first))}</td><td><strong>{num(figure(key, last))}</strong></td></tr>
                ))}
              </tbody>
            </table>
          </>
        )}
        <div className="build">
          <button className="primary" ref={focusStill} onClick={onContinue} data-testid="outcome-continue">{t('outcome.continue')}</button>
          <button data-testid="outcome-replay" onClick={onReplay}>{st('replay.outcome')}</button>
          <button onClick={onCharts}>{t('outcome.charts')}</button>
        </div>
      </section>
    </div>
  );
}
