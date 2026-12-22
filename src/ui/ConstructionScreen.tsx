import { MILLI, civilianNeedsFor, constructionSpeed, economyLedger, type Building, type Command, type CommandResult, type GameState } from '../sim';
import { askConfirm } from './confirm';
import { ArtIcon } from './Art';
import { t, type TextKey } from './lang/en';
import { locale } from './lang/language';
import { CONVERSIONS, conversionDays, conversionWhy, conversionWork, convertsTo, projectName, toolName, type BuildTool } from './buildTool';
import { RULES } from './useGame';
import { wt } from './lang/war.en';
import { tipFor } from './refusals';
import { buyerText } from './flowText';

const number = (milli: number) => (milli / MILLI).toLocaleString(locale(), { maximumFractionDigits: 1 });
const BUILDINGS = Object.keys(RULES.buildings) as Building[];

interface Props {
  state: GameState;
  player: string;
  stateName: (id: string) => string;
  issue: (command: Command) => CommandResult;
  /** The building picked to place on the map, or ''. */
  buildTool: BuildTool | '';
  onBuildTool: (tool: BuildTool | '') => void;
}

const signedPercent = (milli: number) => `${milli > 0 ? '+' : ''}${(milli / 10).toLocaleString(locale())}`;

/** What speeds or slows building here beside infrastructure, one cause to a line. */
function speedCauses(speed: ReturnType<typeof constructionSpeed>): string {
  const lines: string[] = [];
  const add = (label: string, milli: number) => { if (milli !== 0) lines.push(`${label}: ${signedPercent(milli)}%`); };
  add(t('speed.research'), speed.researchMilli);
  for (const p of speed.politics) add(p.key === 'law' ? t('cause.law', { name: t(`law.${p.detail}` as TextKey) }) : t('cause.advisor', { name: t(`advisor.${p.detail}` as TextKey) }), p.milli);
  add(t('speed.conditions'), speed.conditionMilli);
  add(t(speed.peaceSlowReason ? (`speed.peace.${speed.peaceSlowReason}` as TextKey) : 'speed.peace'), speed.peaceSlowMilli);
  return lines.join('\n');
}

/**
 * Construction: the Workshops at the top, then what can be built (pick one, then click states on
 * the map to queue it there), then the queue in the order the Workshops work through it.
 */
export function ConstructionScreen({ state, player, stateName, issue, buildTool, onBuildTool }: Props) {
  const ledger = economyLedger(state, RULES, player);
  const needs = ((RULES.politics && civilianNeedsFor(state, RULES.politics, player)) ?? RULES.civilianNeedsMilli) / 10;
  const buyers = buyerText(state, player);
  const speed = constructionSpeed(state, RULES, player);
  // What a site queued now would get: the Workshops left over, or, with none, what it would get when some come free.
  const crew = Math.min(RULES.maxWorkshopsPerProject, ledger.idle > 0 ? ledger.idle : ledger.available);
  const speedLines = speedCauses(speed);
  return (
    <>
      <div className="figures">
        <div className="figure" title={t('economy.workshopsWhy')}><ArtIcon id="workshop" big /><strong>{ledger.workshops}</strong><small>{t('economy.workshops')}</small></div>
        <div className="figure" title={`${t('economy.civilianNeedsWhy', { share: needs })}${ledger.traded !== 0 ? `\n${t('economy.traded')}: ${ledger.traded}. ${t('economy.tradedWhy')}` : ''}${buyers ? `\n${buyers}` : ''}`}><strong>{ledger.civilianNeeds}</strong><small>{t('economy.civilianNeeds')}</small></div>
        <div className="figure" title={`${t('economy.availableWhy')}\n${t('economy.assignedWhy', { max: RULES.maxWorkshopsPerProject })}`}><strong>{ledger.assigned}<span className="muted"> / {ledger.available}</span></strong><small>{t('economy.assigned')}</small></div>
        <div className={`figure${ledger.idle > 0 ? ' warn' : ''}`} title={t('economy.idleWhy')}><strong>{ledger.idle}</strong><small>{t('economy.idle')}</small></div>
      </div>
      {/* With trade, the free and idle Workshops can outnumber the country's own: say how they add up. */}
      {ledger.traded !== 0 && <p className="hint" data-testid="workshop-sum">{t(ledger.traded > 0 ? 'economy.sum' : 'economy.sumBuying', { all: ledger.workshops, needs: ledger.civilianNeeds, traded: Math.abs(ledger.traded), free: ledger.available })}</p>}
      {ledger.peaceSlowMilli < 0 && <p className="hint" title={t(ledger.peaceSlowReason ? (`economy.peaceSlowWhy.${ledger.peaceSlowReason}` as TextKey) : 'economy.peaceSlowWhy')}>{t('economy.peaceSlow', { percent: Math.round(-ledger.peaceSlowMilli / 10) })}</p>}
      <h2>{t('construct.build')}</h2>
      <div className="palette buildings" data-testid="build-palette">
        {BUILDINGS.map((b) => {
          const rule = RULES.buildings[b];
          const daily = Math.floor((crew * RULES.workshopOutputDailyMilli * Math.max(0, MILLI + speed.totalMilli)) / MILLI);
          const days = daily > 0 ? Math.ceil(rule.costMilli / daily) : -1;
          return (
            <button key={b} className={buildTool === b ? 'active' : ''} aria-pressed={buildTool === b} data-testid={`build-tool-${b}`}
              title={`${t(`construct.what.${b}` as TextKey)}\n${t('construct.cost', { work: number(rule.costMilli), max: RULES.maxWorkshopsPerProject })}\n${days < 0 ? t('construct.never') : t(ledger.idle > 0 ? 'construct.now' : 'construct.later', { days, n: crew })}${speedLines ? `\n${speedLines}` : ''}\n${t(rule.usesSlot ? 'construct.slot' : 'construct.levels', { max: rule.maxLevel })}`}
              onClick={() => onBuildTool(buildTool === b ? '' : b)}>
              <ArtIcon id={b} big />
              <span>{t(`building.${b}`)}</span>
              <small className="muted">{days < 0 ? t('construct.noWorkshops') : ledger.idle > 0 ? t('construct.days', { n: days }) : t('construct.waitsThen', { n: days })}</small>
            </button>
          );
        })}
      </div>
      <h2>{t('construct.convert')}</h2>
      <div className="palette buildings" data-testid="convert-palette">
        {CONVERSIONS.map((tool) => {
          const days = conversionDays(state, player, tool);
          return (
            <button key={tool} className={buildTool === tool ? 'active' : ''} aria-pressed={buildTool === tool} data-testid={`build-tool-${tool}`}
              title={[conversionWhy(state, player, tool), speedLines].filter(Boolean).join('\n')}
              onClick={() => onBuildTool(buildTool === tool ? '' : tool)}>
              <ArtIcon id={convertsTo(tool)!} big />
              <span>{toolName(tool)}</span>
              <small className="muted">{days < 0 ? t('construct.noWorkshops') : `${t('convert.work', { work: conversionWork(state, player, tool) })}, ${ledger.idle > 0 ? t('construct.days', { n: days }) : t('construct.waitsThen', { n: days })}`}</small>
            </button>
          );
        })}
      </div>
      <p className={`hint${buildTool ? ' armed' : ''}`} data-testid="build-hint">{buildTool ? `${t('construct.armed', { building: toolName(buildTool) })} ${t('construct.mapKey')}` : t('construct.pick')}</p>
      <h2>{t('economy.queue')}</h2>
      {ledger.projects.length === 0 && <p className="hint">{t('economy.queueEmpty')}</p>}
      <ol className="lines">
        {ledger.projects.map((p, i) => {
          const level = state.states[p.state]?.infrastructure ?? 0;
          const total = 1000 + level * RULES.infrastructureSpeedBonusMilli + speed.totalMilli;
          const why = [
            t('economy.projectWhy', {
              workshops: p.workshops,
              output: number(RULES.workshopOutputDailyMilli),
              speed: Math.max(0, total) / 10,
              daily: number(p.dailyMilli),
              done: number(p.progressMilli),
              cost: number(p.costMilli),
            }),
            t('speed.base'),
            level > 0 ? t('speed.infrastructure', { level, n: signedPercent(level * RULES.infrastructureSpeedBonusMilli) }) : '',
            speedLines,
          ].filter(Boolean).join('\n');
          return (
            <li key={i} className={`line-card project${p.workshops === 0 ? ' waiting' : ''}`} title={why} data-testid="project">
              <span className="project-icon"><ArtIcon id={p.building} big /></span>
              <div className="line-body">
                <div className="queue-head">
                  <strong>{projectName(p)}</strong>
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
