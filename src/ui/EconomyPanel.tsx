import { useState } from 'react';
import { MILLI, economyLedger, productionLedger, resourceLedger, sortedIds, type Command, type CommandResult, type GameState } from '../sim';
import { en as EN_KEYS, t, type TextKey } from './lang/en';
import { RULES } from './useGame';

interface Props {
  state: GameState;
  player: string;
  onPlayer: (id: string) => void;
  stateName: (id: string) => string;
  issue: (command: Command) => CommandResult;
}

/** Tonnes shown as thousand tonnes. */
const kt = (tonnes: number) => (tonnes / 1000).toLocaleString('en', { maximumFractionDigits: 1 });
const number = (milli: number) => (milli / MILLI).toLocaleString('en', { maximumFractionDigits: 1 });

/** The country's Workshops and what they are building, with the cause of every number on hover. */
export function EconomyPanel({ state, player, onPlayer, stateName, issue }: Props) {
  const [tab, setTab] = useState<'construction' | 'production' | 'resources'>('construction');
  const ledger = economyLedger(state, RULES, player);
  const production = productionLedger(state, RULES, player);
  const equipmentName = (id: string) => (`equipment.${id}` in EN_KEYS ? t(`equipment.${id}` as TextKey) : id);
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
      <div className="tabs" role="tablist">
        {(['construction', 'production', 'resources'] as const).map((id) => (
          <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>
            {t(`tab.${id}`)}
          </button>
        ))}
      </div>
      {tab === 'resources' && (
        <>
          <table className="resources" data-testid="resources">
            <thead>
              <tr><th>{t('resources.unit')}</th><th className="num">{t('resources.output')}</th><th className="num">{t('resources.need')}</th><th className="num">{t('resources.balance')}</th><th className="num">{t('resources.stock')}</th></tr>
            </thead>
            <tbody>
              {resourceLedger(state, RULES, player).map((r) => (
                <tr key={r.resource} title={t('resources.why', { factories: r.factories, each: RULES.resources[r.resource]!.needPerFactoryDailyTonnes.toLocaleString('en'), need: kt(r.needDaily) })}>
                  <td>{`resource.${r.resource}` in EN_KEYS ? t(`resource.${r.resource}` as TextKey) : r.resource}</td>
                  <td className="num">{kt(r.outputDaily)}</td>
                  <td className="num">{kt(r.needDaily)}</td>
                  <td className={`num ${r.balanceDaily < 0 ? 'bad' : 'good'}`}>{r.balanceDaily > 0 ? '+' : ''}{kt(r.balanceDaily)}</td>
                  <td className="num">{kt(r.stock)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="hint">{t('resources.note')}</p>
        </>
      )}
      {tab === 'production' && (
        <>
          <table className="ledger plain">
            <tbody>
              <tr title={t('production.arsenalsWhy')}><td>{t('production.arsenals')}</td><td className="num">{production.arsenals}</td></tr>
              <tr><td>{t('production.assigned')}</td><td className="num">{production.assigned}</td></tr>
              <tr title={t('production.idleWhy')}><td>{t('production.idle')}</td><td className="num" data-testid="idle-arsenals">{production.idle}</td></tr>
            </tbody>
          </table>
          <h2>{t('production.lines')}</h2>
          {production.lines.length === 0 && <p className="hint">{t('production.none')}</p>}
          <ol className="queue">
            {production.lines.map((line, i) => (
              <li key={i} title={t('production.lineWhy', {
                arsenals: line.arsenals,
                output: number(RULES.arsenalOutputDailyMilli),
                efficiency: Math.round(line.efficiencyMilli / 10),
                daily: number(line.dailyMilli),
                cost: number(line.costMilli),
                cap: RULES.lineEfficiencyCapMilli / 10,
                start: RULES.lineEfficiencyStartMilli / 10,
              })}>
                <div className="queue-head">
                  <span>{equipmentName(line.equipment)}</span>
                  <span className="muted">{t('production.perDay', { n: (line.itemsDailyMilli / MILLI).toFixed(2) })}</span>
                </div>
                <div className="bar"><div style={{ width: `${(line.efficiencyMilli * 100) / RULES.lineEfficiencyCapMilli}%` }} /></div>
                <div className="queue-head small">
                  <span className="muted">{t('production.efficiency', { n: Math.round(line.efficiencyMilli / 10) })}</span>
                  <span className="muted" data-testid={`stock-${line.equipment}`}>{t('production.stock', { n: line.stock.toLocaleString('en') })}</span>
                </div>
                <div className="queue-actions">
                  <span className="muted">{line.arsenals} {t('production.arsenals')}</span>
                  <button disabled={line.arsenals === 0} aria-label={t('production.fewer')} title={t('production.fewer')}
                    onClick={() => issue({ type: 'production.setArsenals', country: player, index: i, arsenals: line.arsenals - 1 })}>−</button>
                  <button disabled={production.idle === 0} aria-label={t('production.more')} title={t('production.more')}
                    onClick={() => issue({ type: 'production.setArsenals', country: player, index: i, arsenals: line.arsenals + 1 })}>+</button>
                  <button aria-label={t('production.remove')} title={t('production.remove')}
                    onClick={() => issue({ type: 'production.removeLine', country: player, index: i })}>✕</button>
                </div>
              </li>
            ))}
          </ol>
          <select className="add-line" value="" data-testid="add-line" aria-label={t('production.add')}
            onChange={(e) => e.target.value && issue({ type: 'production.addLine', country: player, equipment: e.target.value })}>
            <option value="">{t('production.add')}</option>
            {Object.keys(RULES.equipment).map((id) => <option key={id} value={id}>{equipmentName(id)}</option>)}
          </select>
        </>
      )}
      {tab === 'construction' && (<>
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
      </>)}
    </section>
  );
}
