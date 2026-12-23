import { Brief3Icon } from './Brief3Icon';
import { FormationOverview } from './FormationOverview';
import { askConfirm } from './confirm';
import { locale } from './lang/language';
import { AGGRESSIONS, pincerClosed, armyBonusMilli, holders, logisticsCutMilli, logisticsOf, traitHoursOf, freeGenerals, dateFromHour, formatDate, hasNavalSuperiority, planningDailyMilli, planningMaxMilli, sortedIds, type ArmyState, type Command, type CommandResult, type GameState, type LandData, type UnitState } from '../sim';
import { ordinal, t, type TextKey } from './lang/en';
import { unitName } from './ArmyPanel';
import { madeUpGeneral } from './generalNames';
import { Portrait } from './Portrait';
import { operationOdds } from './operationOdds';
import { beachOdds } from './beachOdds';
import { INTEL_RULES } from './useGame';
import { pincerPartners } from './pincer';
import { wt } from './lang/war.en';
import { fitIntoArmy, newArmyFrom, nextArmy } from './selection';
import { facingAtWar, frontChoices, operationRoute, theatreOf, type Route } from './operationRoute';
import { firstReason, tipFor } from './refusals';
import { countryName } from './names';

export type DrawMode = 'none' | 'sector' | 'line' | 'arrow' | 'pincer' | 'landing' | 'fallback';

export const armyName = (army: ArmyState) => t('ops.armyName', { n: ordinal(army.number) });
export const generalName = (army: ArmyState) => army.general.name || madeUpGeneral(army.owner, army.number);
const stars = (skill: number) => '★'.repeat(skill) + '☆'.repeat(Math.max(0, 5 - skill));
const pct = (milli: number) => Math.round(milli / 10);

/** What stands between an army and the enemy it faces, in plain words, or '' when it can attack (on foot or by ship). */
export function whyNoAttack(state: GameState, army: ArmyState, route: Route): string {
  const name = army.enemy ? countryName(state, army.enemy) : t('ops.allEnemies');
  if (route.kind === 'empty') return wt('route.empty');
  if (!facingAtWar(state, army)) return army.enemy ? wt('route.peace', { name }) : wt('route.peaceAll');
  if (route.kind === 'noBorder') return army.enemy ? wt('route.noBorder', { name }) : wt('route.noBorderAll');
  if (route.kind === 'sector') return wt('route.sector', { name });
  if (route.kind === 'noWay') return wt('route.noWay', { name });
  if (route.kind === 'noConvoys') return wt('route.noConvoys', { name });
  return '';
}

interface Props {
  /** Formations picked on the map (by box, Shift-click or control group), beside the one in `unit`. */
  picked?: string[];
  state: GameState;
  land: LandData;
  player: string;
  issue: (command: Command) => CommandResult;
  flash: (text: string) => void;
  armyId: string;
  onPickArmy: (id: string) => void;
  /** The player's formations in the selected province. */
  here: UnitState[];
  /** The selected formation, if it is the player's. */
  unit: UnitState | undefined;
  draw: DrawMode;
  /** What is being drawn: states for a sector, provinces for a line. */
  draft: (string | number)[];
  onDraw: (mode: DrawMode) => void;
  onFinishDraw: () => void;
  /** The other army chosen for a pincer being drawn, and how to choose it. */
  pincerWith: string;
  onPincerWith: (army: string) => void;
  placeName: (province: number) => string;
  /** The name of the port in a province. */
  portName: (province: number) => string;
  /** Selects a formation and shows it on the map. */
  onPickUnit?: (unit: string) => void;
}

/** The player's armies and their Operations: fronts, defensive lines and offensives. */
export function ArmiesPanel({ picked = [], state, land, player, issue, flash, armyId, onPickArmy, here, unit, draw, draft, onDraw, onFinishDraw, pincerWith, onPincerWith, placeName, portName, onPickUnit }: Props) {
  const ops = land.rules.operations;
  if (!ops) return null;
  const armies = sortedIds(state.armies).map((id) => state.armies[id]!).filter((a) => a.owner === player);
  const army = state.armies[armyId]?.owner === player ? state.armies[armyId] : undefined;
  const run = (command: Command, done?: string) => {
    const r = issue(command);
    flash(r.ok ? done ?? '' : r.reason);
    return r.ok;
  };
  const armyOf = new Map<string, ArmyState>();
  for (const a of armies) for (const u of a.units) armyOf.set(u, a);
  const loose = sortedIds(state.units).filter((id) => state.units[id]!.owner === player && !armyOf.has(id));
  // Countries the player's ground touches (or an ally's, for an enemy it cannot reach from home), for the front.
  const partners = army ? pincerPartners(state, land, army, picked) : [];
  const partner = partners.find((a) => a.id === pincerWith) ?? partners[0];
  /** Starts or halts the offensive; both armies of a pincer move together. */
  const execute = (on: boolean) => {
    if (!army) return;
    for (const id of [army.id, army.pincer]) if (id) run({ type: 'army.execute', country: player, army: id, on }, t(on ? 'ops.executed' : 'ops.halted'));
  };
  const theatre = theatreOf(state, land, player);
  const byName = (a: string, b: string) => countryName(state, a).localeCompare(countryName(state, b), 'en');
  const facing = frontChoices(state, theatre.contacts, player, army?.plan === 'front' ? army.enemy : '');
  const route: Route = army && army.plan === 'front' ? operationRoute(state, land, army, theatre) : { kind: 'land' };
  const blocked = army && army.plan === 'front' ? whyNoAttack(state, army, route) : '';
  /** Raises an army from these formations, those in no army first, and says how many are still without one. */
  const raise = (ids: string[]) => {
    const { units, left } = newArmyFrom(state, ids, ops.maxUnitsPerArmy);
    const id = nextArmy(state);
    if (run({ type: 'army.create', country: player, units }, left.length > 0 ? wt('ops.raisedLeft', { n: units.length, left: left.length }) : t('ops.raised'))) onPickArmy(id);
  };
  const mineHere = here.filter((u) => u.owner === player).map((u) => u.id);
  /** Why a general has, or will have, a trait: the hours it takes, the kind of fighting, and what it adds where. */
  const traitWhy = (id: string) => {
    const rule = ops.traits?.[id];
    const name = t(`ops.trait.${id}` as TextKey);
    if (!rule) return name;
    const both = (rule.attackMilli ?? 0) > 0 && (rule.defenceMilli ?? 0) > 0;
    const why = t('ops.traitWhy', { name, hours: rule.hours.toLocaleString(locale()), kind: t(`ops.trait.kind.${rule.earn}` as TextKey), bonus: (rule.attackMilli ?? rule.defenceMilli ?? 0) / 10, what: t(both ? 'ops.trait.what.both' : rule.attackMilli ? 'ops.trait.what.attack' : 'ops.trait.what.defence') });
    if (!rule.ground && !rule.unitTypes) return why;
    const on = rule.ground ? t('ops.trait.on', { ground: rule.ground.map((g) => t(`terrain.${g}` as TextKey).toLowerCase()).join(', ') }) : '';
    const kinds = rule.unitTypes ? t('ops.trait.with', { kinds: rule.unitTypes.map((k) => t(`unitType.${k}` as TextKey).toLowerCase()).join(', ') }) : '';
    return why + t('ops.traitOnly', { on, with: kinds });
  };
  /** Traits the selected army's general is part of the way to, nearest first. */
  const earning = army && ops.traits
    ? Object.keys(ops.traits).sort()
        .filter((id) => !army.general.traits?.includes(id))
        .map((id) => ({ id, have: traitHoursOf(army.general, id, ops.traits![id]!), need: ops.traits![id]!.hours }))
        .filter((e) => e.have > 0)
        .sort((a, b) => b.have * a.need - a.have * b.need || (a.id < b.id ? -1 : 1))
        .slice(0, 3)
    : [];
  return (
    <div data-testid="armies">
      <p className="hint">{t('ops.intro', { max: ops.maxUnitsPerArmy })}</p>
      <div className="build">
        <button disabled={mineHere.length === 0} title={tipFor(mineHere.length === 0 && wt('why.nobodyHere'), t('ops.raiseHereWhy'))} onClick={() => raise(mineHere)} data-testid="army-raise-here">
          {t('ops.raiseHere', { n: mineHere.length })}
        </button>
        <button disabled={loose.length === 0} title={tipFor(loose.length === 0 && wt('why.noneLoose'), t('ops.raiseLooseWhy'))} onClick={() => raise(loose)}>
          {t('ops.raiseLoose', { n: Math.min(loose.length, ops.maxUnitsPerArmy) })}
        </button>
      </div>
      {armies.length === 0 ? (
        <p className="muted">{t('ops.none')}</p>
      ) : (
        <ul className="lines">
          {armies.map((a) => {
            const units = a.units.map((u) => state.units[u]).filter((u) => u !== undefined);
            const org = units.length > 0 ? Math.floor(units.reduce((n, u) => n + u.organisationMilli, 0) / units.length / 10) : 0;
            const fighting = units.some((u) => u.lastCombatHour >= 0 && u.lastCombatHour >= state.hour - 2);
            return (
              <li key={a.id}>
                <button className={`line-card army-row${a.id === army?.id ? ' active' : ''}${fighting ? ' fighting' : ''}`} onClick={() => onPickArmy(a.id === army?.id ? '' : a.id)} data-testid="army-row">
                  <Portrait name={generalName(a)} small role={a.general.name ? undefined : 'general'} noTip />
                  <span className="line-body">
                    <span className="line-head"><strong>{armyName(a)}</strong><span className="stars">{stars(a.general.skill)}</span></span>
                    <small className="muted">{generalName(a)} · {t('ops.formations', { n: a.units.length })}</small>
                    <span className="bar" title={t('ops.orgWhy', { n: org })}><span style={{ width: `${org}%` }} /></span>
                    <small className={a.executing ? 'bad' : 'muted'}>{planLabel(state, a, a.executing ? whyNoAttack(state, a, operationRoute(state, land, a, theatre)) : '')}</small>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {!army && (
        <details className="fold" open>
          <summary><h2>{t('overview.title')}</h2></summary>
          <FormationOverview state={state} player={player} armies={armies} placeName={placeName} onPick={onPickUnit} armyName={armyName} />
        </details>
      )}
      {army && (
        <div className="unit" data-testid="army-details">
          <div className="leader-card">
            <Portrait name={generalName(army)} role={army.general.name ? undefined : 'general'} />
            <div className="leader-facts">
              <strong className="leader-name">{armyName(army)}</strong>
              <span data-testid="army-general" title={t('ops.generalWhy', { atk: (ops.skillAttackMilli / 10) * (army.general.skill - 1), def: (ops.skillDefenceMilli / 10) * (army.general.skill - 1), per: ops.skillAttackMilli / 10 })} style={{ cursor: 'help' }}>{generalName(army)} <span className="stars">{stars(army.general.skill)}</span></span>
              <select value="" data-testid="change-general" title={t('ops.changeGeneralWhy')} onChange={(e) => {
                const [how, id] = [e.target.value.slice(0, 1), e.target.value.slice(2)];
                if (how === 'g') run({ type: 'army.appoint', country: player, army: army.id, general: id }, t('ops.generalChanged', { name: id }));
                if (how === 'a') run({ type: 'army.swapGeneral', country: player, army: army.id, from: id }, t('ops.generalChanged', { name: generalName(state.armies[id]!) }));
              }}>
                <option value="">{t('ops.changeGeneral')}</option>
                {freeGenerals(state, land, player).length > 0 && (
                  <optgroup label={t('ops.freeGenerals')}>
                    {freeGenerals(state, land, player).map((g) => <option key={g.name} value={`g:${g.name}`}>{t('ops.generalOption', { name: g.name, skill: g.skill })}</option>)}
                  </optgroup>
                )}
                {armies.length > 1 && (
                  <optgroup label={t('ops.swapGenerals')}>
                    {armies.filter((a) => a.id !== army.id && a.general.name !== '').map((a) => <option key={a.id} value={`a:${a.id}`}>{t('ops.generalOptionArmy', { name: generalName(a), skill: a.general.skill, army: armyName(a) })}</option>)}
                  </optgroup>
                )}
              </select>
              <div className="chips" data-testid="army-traits">
                {(army.general.traits ?? []).length === 0
                  ? <small className="muted">{t('ops.noTraits')}</small>
                  : (army.general.traits ?? []).map((id) => <span key={id} className="chip" title={traitWhy(id)}><Brief3Icon id={`trait-${id}`} />{t(`ops.trait.${id}` as TextKey)}</span>)}
              </div>
              {earning.length > 0 && (
                <small className="muted" data-testid="army-traits-next">
                  {t('ops.traitsNext')}: {earning.map((e, i) => <span key={e.id} title={traitWhy(e.id)} style={{ cursor: 'help' }}>{i > 0 ? ', ' : ''}{t('ops.traitProgress', { name: t(`ops.trait.${e.id}` as TextKey), have: e.have.toLocaleString(locale()), need: e.need.toLocaleString(locale()) })}</span>)}
                </small>
              )}
              {ops.logisticsCutMilli !== undefined && (
                <small className="muted" data-testid="army-logistics" title={t('ops.logisticsWhy', { cut: logisticsCutMilli(ops, army.general) / 10, per: ops.logisticsCutMilli / 10, days: (army.general.logisticsDays ?? 0).toLocaleString(locale()), steps: (ops.logisticsDays ?? []).map((d) => d.toLocaleString(locale())).join(', ') })} style={{ cursor: 'help' }}>
                  {t('ops.logistics')}: <span className="stars">{stars(logisticsOf(army.general))}</span>
                </small>
              )}
              {(ops.skillHours || ops.traits) && (
                <small className="muted" data-testid="army-hours" title={t('ops.battleHoursWhy', { steps: (ops.skillHours ?? []).map((h) => h.toLocaleString(locale())).join(', ') })} style={{ cursor: 'help' }}>
                  {t('ops.battleHours')}: {t('ops.battleHoursValue', { attack: (army.general.attackHours ?? 0).toLocaleString(locale()), defence: (army.general.defenceHours ?? 0).toLocaleString(locale()) })}
                </small>
              )}
            </div>
          </div>
          <div className="figures two">
            <div className="figure" title={t('ops.planningWhy', { daily: planningDailyMilli(ops, army) / 10, max: pct(planningMaxMilli(ops, army)), decay: ops.planningDecayDailyMilli / 10, defence: ops.planningDefenceShareMilli / 10 })}>
              <strong data-testid="army-planning">{t('ops.planningValue', { now: pct(army.planningMilli), max: pct(planningMaxMilli(ops, army)) })}</strong>
              <div className="bar"><div style={{ width: `${planningMaxMilli(ops, army) > 0 ? Math.min(100, (army.planningMilli * 100) / planningMaxMilli(ops, army)) : 0}%` }} /></div>
              <small>{t('ops.planning')}</small>
            </div>
            <div className="figure" title={t('ops.bonusWhy')}>
              <strong>{t('ops.bonusValue', { atk: pct(armyBonusMilli(ops, army, true)), def: pct(armyBonusMilli(ops, army, false)) })}</strong>
              <small>{t('ops.bonus')}</small>
            </div>
          </div>
          <p className="hint" data-testid="army-plan">{t('ops.plan')}: {planLabel(state, army, blocked)}</p>
          <details className="fold">
          <summary><h2>{t('ops.formationsTitle')} <small className="muted">{army.units.length}</small></h2></summary>
          <ul className="queue">
            {army.units.slice(0, 30).map((id) => {
              const u = state.units[id];
              return u ? (
                <li key={id} className="queue-head">
                  <span>{unitName(state, u)}</span>
                  <span className="muted">{placeName(u.province)}{u.path.length > 0 ? ' →' : ''}</span>
                </li>
              ) : null;
            })}
          </ul>
          </details>
          <div className="build">
            {picked.length > 1 ? (() => {
              const fit = fitIntoArmy(state, land, army.id, picked);
              return <button disabled={fit.units.length === 0} data-testid="army-add-picked" title={fit.units.length === 0 ? wt(picked.every((id) => army.units.includes(id)) ? 'why.allInArmy' : 'why.armyFull') : fit.left > 0 ? wt('select.putInWhy', { army: armyName(army), n: fit.units.length, left: fit.left }) : wt('select.putInAllWhy', { army: armyName(army), n: fit.units.length })} onClick={() => run({ type: 'army.assign', country: player, army: army.id, units: fit.units }, t('ops.added'))}>{wt('ops.addPicked', { n: fit.units.length })}</button>;
            })() : (
              <button disabled={!unit || unit.owner !== player || army.units.includes(unit.id)} title={firstReason([!unit || unit.owner !== player, wt('why.pickFormation')], [!!unit && army.units.includes(unit.id), wt('why.inThisArmy')])} onClick={() => unit && run({ type: 'army.assign', country: player, army: army.id, units: [unit.id] }, t('ops.added'))}>{t('ops.addSelected')}</button>
            )}
            <button disabled={mineHere.filter((id) => !army.units.includes(id)).length === 0} title={firstReason([mineHere.length === 0, wt('why.nobodyHere')], [mineHere.every((id) => army.units.includes(id)), wt('why.allInArmy')])} onClick={() => run({ type: 'army.assign', country: player, army: army.id, units: mineHere.filter((id) => !army.units.includes(id)) }, t('ops.added'))}>{t('ops.addHere')}</button>
            <button disabled={!unit || !army.units.includes(unit.id)} title={!unit || !army.units.includes(unit.id) ? wt('why.pickFromArmy') : ''} onClick={() => unit && run({ type: 'army.release', country: player, units: [unit.id] }, t('ops.removed'))}>{t('ops.removeSelected')}</button>
          </div>

          <h2>{t('ops.frontTitle')}</h2>
          <p className="hint">{t('ops.frontHint')}</p>
          <label className="play-as">
            {t('ops.facing')}
            <select
              value={army.plan === 'front' ? army.enemy || '*' : ''}
              onChange={(e) => e.target.value !== '' && run({ type: 'army.front', country: player, army: army.id, enemy: e.target.value === '*' ? '' : e.target.value, sector: [] }, t('ops.frontSet'))}
              data-testid="army-enemy"
            >
              <option value="">{t('ops.facingNone')}</option>
              <option value="*">{t('ops.facingAll')}</option>
              {facing.enemies.length > 0 && (
                <optgroup label={wt('ops.facingEnemies')}>
                  {[...facing.enemies].sort(byName).map((id) => <option key={id} value={id}>{countryName(state, id)}</option>)}
                </optgroup>
              )}
              {facing.neighbours.length > 0 && (
                <optgroup label={wt('ops.facingNeighbours')}>
                  {[...facing.neighbours].sort(byName).map((id) => <option key={id} value={id}>{countryName(state, id)}</option>)}
                </optgroup>
              )}
            </select>
          </label>
          {army.plan === 'front' && blocked === '' && route.kind === 'sea' && (
            <p className="hint" data-testid="army-by-sea">{wt('route.sea', { from: portName(route.from), to: portName(route.to), days: route.days })}{route.atOnce > 0 ? ` ${wt('route.convoys', { n: route.atOnce })}` : ''}</p>
          )}
          {blocked !== '' && <p className={facingAtWar(state, army) || army.executing ? 'bad' : 'hint'} data-testid="army-blocked">{blocked}</p>}
          {army.plan === 'front' && (
            <p className="hint" data-testid="army-sector">
              {army.sector.length === 0 ? t('ops.sectorAll') : t('ops.sectorSome', { n: army.sector.length })}
            </p>
          )}
          <div className="build">
            {draw === 'sector' ? (
              <>
                <button className="active" onClick={onFinishDraw} data-testid="sector-done">{t('ops.sectorDone', { n: draft.length })}</button>
                <button onClick={() => onDraw('none')}>{t('ops.cancel')}</button>
              </>
            ) : (
              <button disabled={army.plan !== 'front'} title={tipFor(army.plan !== 'front' && wt('why.needFront'), t('ops.sectorWhy'))} onClick={() => onDraw('sector')}>{t('ops.sectorDraw')}</button>
            )}
            {army.plan === 'front' && army.sector.length > 0 && draw !== 'sector' && (
              <button onClick={() => run({ type: 'army.front', country: player, army: army.id, enemy: army.enemy, sector: [] }, t('ops.frontSet'))}>{t('ops.sectorClear')}</button>
            )}
          </div>

          <h2>{t('ops.lineTitle')}</h2>
          <div className="build">
            {draw === 'line' ? (
              <>
                <button className="active" onClick={onFinishDraw} disabled={draft.length === 0} title={draft.length === 0 ? wt('why.drawLine') : ''} data-testid="line-done">{t('ops.lineDone', { n: draft.length })}</button>
                <button onClick={() => onDraw('none')}>{t('ops.cancel')}</button>
              </>
            ) : (
              <button title={t('ops.lineWhy')} onClick={() => onDraw('line')} data-testid="line-draw">{t('ops.lineDraw')}</button>
            )}
          </div>

          {ops.fallback && (
            <>
              <h2>{t('ops.fallbackTitle')}</h2>
              <div className="build">
                {draw === 'fallback' ? (
                  <>
                    <button className="active" onClick={onFinishDraw} data-testid="fallback-done">{t('ops.lineDone', { n: draft.length })}</button>
                    <button onClick={() => onDraw('none')}>{t('ops.cancel')}</button>
                  </>
                ) : (
                  <button title={t('ops.fallbackWhy', { worn: pct(ops.fallback.wornBelowMilli), back: pct(ops.fallback.returnAboveMilli) })} onClick={() => onDraw('fallback')} data-testid="fallback-draw">{t('ops.fallbackDraw')}</button>
                )}
                {(army.fallback?.length ?? 0) > 0 && draw !== 'fallback' && (
                  <button onClick={() => run({ type: 'army.fallback', country: player, army: army.id, provinces: [] }, t('ops.fallbackCleared'))}>{t('ops.fallbackClear')}</button>
                )}
              </div>
              {(army.fallback?.length ?? 0) > 0 && <p className="hint" data-testid="army-fallback">{t('ops.fallbackHas', { n: army.fallback!.length })}</p>}
            </>
          )}
          {land.rules.landings && (
            <>
              <h2>{wt('landing.title')}</h2>
              <div className="build">
                {draw === 'landing' ? (
                  <button className="active" onClick={() => onDraw('none')}>{wt('landing.pick')}</button>
                ) : (
                  <button title={wt('landing.planWhy', { convoys: land.rules.landings.convoysPerLanding, days: land.rules.landings.seaPrepDays })} onClick={() => onDraw('landing')} data-testid="landing-draw">{wt('landing.plan')}</button>
                )}
              </div>
            </>
          )}
          {army.invasion && (
            <div className="build">
              <p className="hint" data-testid="army-invasion">{(state.landings ?? []).some((l) => l.storm !== undefined && army.units.includes(l.unit)) ? t('landing.storming', { place: placeName(army.invasion.target) }) : t('ops.invasion', { place: placeName(army.invasion.target) })} {(() => {
                const waiting = (state.landings ?? []).filter((l) => l.by === 'sea' && army.units.includes(l.unit));
                if (waiting.length === 0) return wt('landing.gathering');
                if (waiting.some((l) => l.storm !== undefined)) return '';
                return wt('landing.ready', { n: waiting.length, all: army.units.length, date: formatDate(dateFromHour(Math.max(...waiting.map((l) => l.readyHour)))) });
              })()}</p>
              {(() => {
                const ours = hasNavalSuperiority(state, land, player, land.seaOf[army.invasion.target] ?? 0);
                return <p className={ours ? 'good' : 'bad'} data-testid="army-invasion-sea" title={wt('landing.seaRule', { ratio: Math.floor((land.rules.landings?.navalSuperiorityMilli ?? 1000) / 10) })}>{wt(ours ? 'landing.seaOurs' : 'landing.seaTheirs')}</p>;
              })()}
              {(() => {
                const beach = beachOdds(state, land, INTEL_RULES, army), assault = land.rules.landings?.assault;
                if (!beach || !assault) return null;
                if (beach.guards === '') return <p className="good" data-testid="army-beach">{wt('landing.beachOpen')}</p>;
                const ratio = (beach.ratioMilli / 1000).toFixed(1);
                const verdict = beach.ratioMilli >= (assault.ai?.oddsMilli ?? 1300) ? 'good' : beach.ratioMilli >= 1000 ? 'even' : 'poor';
                return (
                  <p className={verdict === 'good' ? 'good' : verdict === 'poor' ? 'bad' : 'hint'} data-testid="army-beach" title={wt('landing.beachWhy', { sea: -pct(assault.attackMilli), marine: -pct(assault.marineAttackMilli), fort: -pct(assault.perFortMilli), lost: pct(assault.withdrawStrengthLossMilli) })}>
                    {beach.storming > 0 ? wt('landing.beachStorming', { n: beach.storming, guards: beach.guards }) : wt('landing.beachHeld', { guards: beach.guards })} {wt(`landing.odds.${verdict}`, { ratio })}
                  </p>
                );
              })()}
              <button onClick={() => run({ type: 'army.invade', country: player, army: army.id, target: 0 }, t('ops.invasionCancelled'))}>{t('ops.invasionCancel')}</button>
            </div>
          )}

          <h2>{t('ops.offensiveTitle')}</h2>
          <div className="build">
            {draw === 'arrow' ? (
              <button className="active" onClick={() => onDraw('none')}>{t('ops.arrowPick')}</button>
            ) : (
              <button disabled={army.plan !== 'front'} title={tipFor(army.plan !== 'front' && wt('why.needFront'), t('ops.arrowWhy'))} onClick={() => onDraw('arrow')} data-testid="arrow-draw">{army.target ? t('ops.arrowRedraw') : t('ops.arrowDraw')}</button>
            )}
            {army.target > 0 && <button onClick={() => run({ type: 'army.arrow', country: player, army: army.id, target: 0, style: army.style }, t('ops.arrowRemoved'))}>{t('ops.arrowRemove')}</button>}
          </div>
          {army.target > 0 && (
            <>
              <p className="hint">{t('ops.target', { place: placeName(army.target) })}</p>
              <div className="build" role="group">
                {(['broad', 'spearhead'] as const).map((style) => (
                  <button key={style} className={army.style === style ? 'active' : ''} title={t(`ops.style.${style}.why` as TextKey, { n: ops.spearheadProvinces })} onClick={() => run({ type: 'army.arrow', country: player, army: army.id, target: army.target, style })}>
                    {t(`ops.style.${style}` as TextKey)}
                  </button>
                ))}
              </div>
            </>
          )}
          <div className="build">
            {draw === 'pincer' ? (
              <button className="active" onClick={() => onDraw('none')}>{t('ops.pincerPick')}</button>
            ) : (
              <button
                className={army.pincer ? 'active' : ''}
                disabled={!partner}
                title={partner ? t('ops.pincerWhy', { partner: armyName(partner) }) : t('ops.pincerNone')}
                onClick={() => { if (partner) { onPincerWith(partner.id); onDraw('pincer'); } }}
                data-testid="pincer-draw"
              >{t('ops.pincer')}</button>
            )}
            {partner && partners.length > 1 && (
              <select value={partner.id} aria-label={t('ops.pincerPartner')} title={t('ops.pincerPartner')} onChange={(e) => onPincerWith(e.target.value)}>
                {partners.map((a) => <option key={a.id} value={a.id}>{t('ops.pincerWithOption', { army: armyName(a) })}</option>)}
              </select>
            )}
          </div>
          {army.pincer && state.armies[army.pincer] && (
            <p className="hint" data-testid="pincer-state">
              {t(pincerClosed(state, land, army, holders(state, land)) ? 'ops.pincerClosed' : 'ops.pincerOn', { partner: armyName(state.armies[army.pincer]!), place: placeName(army.target) })}
            </p>
          )}
          <div className="build" role="group">
            {AGGRESSIONS.map((level) => (
              <button key={level} className={army.aggression === level ? 'active' : ''} title={t(`ops.aggression.${level}.why` as TextKey, { odds: ops.oddsMilli[level] / 1000 })} onClick={() => run({ type: 'army.aggression', country: player, army: army.id, aggression: level })}>
                {t(`ops.aggression.${level}` as TextKey)}
              </button>
            ))}
          </div>
          {army.target > 0 && !army.executing && (() => {
            const odds = operationOdds(state, land, army);
            // Nothing to weigh while the army cannot attack, or has yet to cross the water: the lines under the front say so.
            if (!odds || blocked !== '' || (route.kind === 'sea' && odds.fronts === 0)) return null;
            const ratio = odds.ratioMilli === undefined ? undefined : odds.ratioMilli / 1000;
            const verdict = odds.fronts === 0 ? 'none' : odds.ratioMilli === undefined || odds.ratioMilli >= odds.neededMilli * 2 ? 'good' : odds.ratioMilli >= odds.neededMilli ? 'even' : 'poor';
            return (
              <p className={verdict === 'good' ? 'good' : verdict === 'poor' ? 'bad' : 'hint'} data-testid="army-odds" title={wt(ops.forecastOdds ? 'odds.whyForecast' : 'odds.why', { attack: odds.attack.toLocaleString(locale()), defence: odds.defence.toLocaleString(locale()), need: odds.neededMilli / 1000, level: t(`ops.aggression.${army.aggression}` as TextKey), goes: odds.goes, fronts: odds.fronts, plan: pct(army.planningMilli), max: pct(planningMaxMilli(ops, army)), daily: planningDailyMilli(ops, army) / 10 })}>
                {wt(verdict !== 'none' && ratio === undefined ? 'odds.open' : ops.forecastOdds && verdict !== 'none' ? `odds.${verdict}Best` as const : `odds.${verdict}`, { ratio: ratio === undefined ? '' : ratio.toFixed(1), goes: odds.goes, fronts: odds.fronts })}{' '}
                {odds.planDays > 0 ? wt('odds.planDays', { days: odds.planDays }) : wt('odds.planned')}
              </p>
            );
          })()}
          <div className="build">
            {army.executing ? (
              <button onClick={() => execute(false)} data-testid="army-halt">{t('ops.halt')}</button>
            ) : (
              <button className="danger" disabled={army.target === 0 || blocked !== ''} title={tipFor(army.target === 0 ? wt('why.needArrow') : blocked, t('ops.executeWhy'))} onClick={() => execute(true)} data-testid="army-execute">{t('ops.execute')}</button>
            )}
            <button disabled={army.plan === 'none'} title={army.plan === 'none' ? wt('why.noPlan') : ''} onClick={() => run({ type: 'army.clearPlan', country: player, army: army.id }, t('ops.cleared'))}>{t('ops.clear')}</button>
            <button className="danger" onClick={() => askConfirm(t('confirm.disband'), () => { run({ type: 'army.disband', country: player, army: army.id }, t('ops.disbanded')); onPickArmy(''); })}>{t('ops.disband')}</button>
          </div>
        </div>
      )}
    </div>
  );
}

/** An army's plan in a few words. `blocked` is why its offensive cannot attack (`whyNoAttack`), or ''. */
export function planLabel(state: GameState, army: ArmyState, blocked = ''): string {
  if (army.invasion) return t('ops.planInvasion');
  if (army.plan === 'line') return t('ops.planLine', { n: army.line.length });
  if (army.plan === 'front') {
    const facing = army.enemy ? countryName(state, army.enemy) : t('ops.allEnemies');
    if (army.executing) return blocked ? wt('ops.planStuck', { name: facing }) : t('ops.planAttacking', { name: facing });
    if (army.target) return t('ops.planReady', { name: facing });
    return t('ops.planFront', { name: facing });
  }
  return t('ops.planNone');
}
