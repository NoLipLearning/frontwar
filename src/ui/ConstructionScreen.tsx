import { MILLI, civilianNeedsFor, economyLedger, type Building, type Command, type CommandResult, type GameState } from '../sim';
import { askConfirm } from './confirm';
import { ArtIcon } from './Art';
import { t, type TextKey } from './lang/en';
import { locale } from './lang/language';
import { RULES } from './useGame';
import { wt } from './lang/war.en';
import { tipFor } from './refusals';

const number = (milli: number) => (milli / MILLI).toLocaleString(locale(), { maximumFractionDigits: 1 });
const BUILDINGS = Object.keys(RULES.buildings) as Building[];

interface Props {
  state: GameState;
  player: string;
  stateName: (id: string) => string;
  issue: (command: Command) => CommandResult;
  /** The building picked to place on the map, or ''. */
  buildTool: Building | '';
  onBuildTool: (building: Building | '') => void;
}

/**
 * Construction: the Workshops at the top, then what can be built (pick one, then click states on
 * the map to queue it there), then the queue in the order the Workshops work through it.
 */
export function ConstructionScreen({ state, player, stateName, issue, buildTool, onBuildTool }: Props) {
  const ledger = economyLedger(state, RULES, player);
  const needs = ((RULES.politics && civilianNeedsFor(state, RULES.politics, player)) ?? RULES.civilianNeedsMilli) / 10;
  const fullCrew = RULES.maxWorkshopsPerProject * RULES.workshopOutputDailyMilli;
  return (
    <>
      <div className="figures">
        <div className="figure" title={t('economy.workshopsWhy')}><ArtIcon id="workshop" big /><strong>{ledger.workshops}</strong><small>{t('economy.workshops')}</small></div>
        <div className="figure" title={`${t('economy.civilianNeedsWhy', { share: needs })}${ledger.traded !== 0 ? `\n${t('economy.traded')}: ${ledger.traded}. ${t('economy.tradedWhy')}` : ''}`}><strong>{ledger.civilianNeeds}</strong><small>{t('economy.civilianNeeds')}</small></div>
        <div className="figure" title={`${t('economy.availableWhy')}\n${t('economy.assignedWhy', { max: RULES.maxWorkshopsPerProject })}`}><strong>{ledger.assigned}<span className="muted"> / {ledger.available}</span></strong><small>{t('economy.assigned')}</small></div>
        <div className={`figure${ledger.idle > 0 ? ' warn' : ''}`} title={t('economy.idleWhy')}><strong>{ledger.idle}</strong><small>{t('economy.idle')}</small></div>
      </div>
      {ledger.peaceSlowMilli < 0 && <p className="hint" title={t(ledger.peaceSlowReason ? (`economy.peaceSlowWhy.${ledger.peaceSlowReason}` as TextKey) : 'economy.peaceSlowWhy')}>{t('economy.peaceSlow', { percent: Math.round(-ledger.peaceSlowMilli / 10) })}</p>}
      <h2>{t('construct.build')}</h2>
      <div className="palette buildings" data-testid="build-palette">
        {BUILDINGS.map((b) => {
          const rule = RULES.buildings[b];
          const days = Math.ceil(rule.costMilli / Math.max(1, fullCrew));
          return (
            <button key={b} className={buildTool === b ? 'active' : ''} aria-pressed={buildTool === b} data-testid={`build-tool-${b}`}
              title={`${t(`construct.what.${b}` as TextKey)}\n${t('construct.cost', { work: number(rule.costMilli), days, max: RULES.maxWorkshopsPerProject })}\n${t(rule.usesSlot ? 'construct.slot' : 'construct.levels', { max: rule.maxLevel })}`}
              onClick={() => onBuildTool(buildTool === b ? '' : b)}>
              <ArtIcon id={b} big />
              <span>{t(`building.${b}`)}</span>
              <small className="muted">{t('construct.days', { n: days })}</small>
            </button>
          );
        })}
      </div>
      <p className={`hint${buildTool ? ' armed' : ''}`} data-testid="build-hint">{buildTool ? t('construct.armed', { building: t(`building.${buildTool}`) }) : t('construct.pick')}</p>
      <h2>{t('economy.queue')}</h2>
      {ledger.projects.length === 0 && <p className="hint">{t('economy.queueEmpty')}</p>}
      <ol className="lines">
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
            <li key={i} className={`line-card project${p.workshops === 0 ? ' waiting' : ''}`} title={why} data-testid="project">
              <span className="project-icon"><ArtIcon id={p.building} big /></span>
              <div className="line-body">
                <div className="queue-head">
                  <strong>{t(`building.${p.building}`)}</strong>
                  <span className="line-rate">{p.daysLeft >= 0 ? t('economy.days', { n: p.daysLeft }) : t('economy.waiting')}</span>
                </div>
                <div className="muted">{stateName(p.state)}</div>
                <div className="bar"><div style={{ width: `${Math.min(100, (p.progressMilli * 100) / p.costMilli)}%` }} /></div>
                <div className="line-arsenals">
                  <span className="pips" aria-label={`${p.workshops} ${t('economy.workshops')}`}>
                    {Array.from({ length: p.workshops }, (_, n) => <span key={n} className="pip" />)}
                    <span className="pips-n">{p.workshops}</span>
                  </span>
                  <button disabled={i === 0} aria-label={t('economy.moveUp')} title={tipFor(i === 0 && wt('why.first'), t('economy.moveUp'))}
                    onClick={() => issue({ type: 'construction.move', country: player, from: i, to: i - 1 })}>▲</button>
                  <button disabled={i === ledger.projects.length - 1} aria-label={t('economy.moveDown')} title={tipFor(i === ledger.projects.length - 1 && wt('why.last'), t('economy.moveDown'))}
                    onClick={() => issue({ type: 'construction.move', country: player, from: i, to: i + 1 })}>▼</button>
                  <button aria-label={t('economy.cancel')} title={t('economy.cancel')}
                    onClick={() => askConfirm(t('confirm.cancelBuild'), () => issue({ type: 'construction.cancel', country: player, index: i }))}>✕</button>
                </div>
              </div>
            </li>
          );
        })}
      </ol>
    </>
  );
}
