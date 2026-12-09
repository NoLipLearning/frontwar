import { MILLI, economyLedger, sortedIds, type Command, type CommandResult, type GameState } from '../sim';
import { t } from './lang/en';
import { RULES } from './useGame';

interface Props {
  state: GameState;
  player: string;
  onPlayer: (id: string) => void;
  stateName: (id: string) => string;
  issue: (command: Command) => CommandResult;
}

const number = (milli: number) => (milli / MILLI).toLocaleString('en', { maximumFractionDigits: 1 });

/** The country's Workshops and what they are building, with the cause of every number on hover. */
export function EconomyPanel({ state, player, onPlayer, stateName, issue }: Props) {
  const ledger = economyLedger(state, RULES, player);
  const rows: [string, number, string][] = [
    [t('economy.workshops'), ledger.workshops, t('economy.workshopsWhy')],
    [t('economy.civilianNeeds'), -ledger.civilianNeeds, t('economy.civilianNeedsWhy', { share: RULES.civilianNeedsMilli / 10 })],
    [t('economy.available'), ledger.available, t('economy.availableWhy')],
    [t('economy.assigned'), ledger.assigned, t('economy.assignedWhy', { max: RULES.maxWorkshopsPerProject })],
    [t('economy.idle'), ledger.idle, t('economy.idleWhy')],
  ];
  return (
    <section className="panel economy" data-testid="economy-panel">
      <h1>{t('economy.title')}</h1>
      <label className="play-as">
        {t('economy.playAs')}
        <select value={player} onChange={(e) => onPlayer(e.target.value)} data-testid="player">
          {sortedIds(state.countries)
            .sort((x, y) => state.countries[x]!.name.localeCompare(state.countries[y]!.name, 'en') || (x < y ? -1 : 1))
            .map((id) => (
              <option key={id} value={id}>{state.countries[id]!.name}</option>
            ))}
        </select>
      </label>
      <table className="ledger">
        <tbody>
          {rows.map(([label, value, why]) => (
            <tr key={label} title={why}>
              <td>{label}</td>
              <td className="num">{value}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h2>{t('economy.queue')}</h2>
      {ledger.projects.length === 0 && <p className="hint">{t('economy.queueEmpty')}</p>}
      <ol className="queue">
        {ledger.projects.map((p, i) => {
          const level = state.states[p.state]?.infrastructure ?? 0;
          const why = t('economy.projectWhy', {
            workshops: p.workshops,
            output: number(RULES.workshopOutputDailyMilli),
            speed: 100 + (level * RULES.infrastructureSpeedBonusMilli) / 10,
            level,
            daily: number(p.dailyMilli),
            done: number(p.progressMilli),
            cost: number(p.costMilli),
          });
          return (
            <li key={i} title={why}>
              <div className="queue-head">
                <span>{t(`building.${p.building}`)} · {stateName(p.state)}</span>
                <span className="muted">{p.daysLeft >= 0 ? t('economy.days', { n: p.daysLeft }) : t('economy.waiting')}</span>
              </div>
              <div className="bar"><div style={{ width: `${Math.min(100, (p.progressMilli * 100) / p.costMilli)}%` }} /></div>
              <div className="queue-actions">
                <span className="muted">{p.workshops} {t('economy.workshops')}</span>
                <button disabled={i === 0} aria-label={t('economy.moveUp')} title={t('economy.moveUp')}
                  onClick={() => issue({ type: 'construction.move', country: player, from: i, to: i - 1 })}>▲</button>
                <button disabled={i === ledger.projects.length - 1} aria-label={t('economy.moveDown')} title={t('economy.moveDown')}
                  onClick={() => issue({ type: 'construction.move', country: player, from: i, to: i + 1 })}>▼</button>
                <button aria-label={t('economy.cancel')} title={t('economy.cancel')}
                  onClick={() => issue({ type: 'construction.cancel', country: player, index: i })}>✕</button>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
