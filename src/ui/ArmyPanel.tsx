import { locale } from './lang/language';
import { MILLI, formationRule, hoursToArrive, sortedIds, stepCost, supplyPortCapacity, type Battle, type BattleSide, type GameState, type LandData, type SupplyLine, type UnitState } from '../sim';
import { t, type TextKey } from './lang/en';
import { designName } from './FormationsPanel';
import { LAND_RULES } from './useGame';
import { wt } from './lang/war.en';
import { firstReason, tipFor } from './refusals';
import { countryName } from './names';

export const unitName = (state: GameState, unit: UnitState) => t('army.name', { kind: designName(state, unit.formation), n: Number(unit.id.slice(1)) });

export const duration = (hours: number) => (hours >= 24 ? t('army.days', { d: Math.floor(hours / 24), h: hours % 24 }) : t('army.hours', { h: hours }));

const factor = (milli: number) => (milli / MILLI).toFixed(2);
const tenths = (milli: number) => String(Math.round(milli / 100) / 10);

interface Props {
  state: GameState;
  land: LandData;
  player: string;
  /** Formations standing in the selected province. */
  here: UnitState[];
  /** Foreign formations here that the player's intel cannot pick out: one line per country, with an estimate. */
  foreign?: { owner: string; text: string; why: string }[];
  unit: UnitState | undefined;
  selectedProvince: number;
  placeName: (province: number) => string;
  onPick: (id: string) => void;
  onMarch: (province: number) => void;
  /** Whether march orders go by train where they can, and the switch for it. */
  byTrain?: boolean;
  onByTrain?: () => void;
  onStop: () => void;
  /** Orders a landing on the selected province, from the sea or by parachute, or a voyage to the selected port of your own. */
  onLand: (by: 'sea' | 'air' | 'ship') => void;
  onCancelLanding: () => void;
  /** Links the selected formation to another design. */
  onDesign: (template: string) => void;
  /** The battle the selected formation, or the selected province, is in. */
  battle: Battle | undefined;
  /** How the selected formation is fed. */
  supply: SupplyLine | undefined;
  /** The name of the port in a province. */
  portName: (province: number) => string;
  /** The army the selected formation belongs to, by name, or ''. */
  armyLabel: string;
}

/** Formations in the selected province, and the details and orders of the selected formation. */
export function ArmyPanel({ state, land, player, here, foreign = [], unit, selectedProvince, placeName, onPick, onMarch, byTrain = false, onByTrain, onStop, onLand, onCancelLanding, onDesign, battle, supply, portName, armyLabel }: Props) {
  const rule = unit ? formationRule(state, land, unit.formation) : undefined;
  const experience = land.rules.combat.experience;
  const next = unit?.path[0];
  const step = unit && next !== undefined ? stepCost(land, rule, unit.province, next) : null;
  const mine = unit?.owner === player;
  /** Why the picked place is no destination for this formation, or ''. */
  const noPlace = firstReason([selectedProvince === 0, wt('why.pickPlace')], [selectedProvince === unit?.province, wt('why.standingThere')]);
  const landing = unit ? state.landings?.find((l) => l.unit === unit.id) : undefined;
  return (
    <section className="panel army" data-testid="army-panel">
      {battle && <BattleReport state={state} land={land} player={player} battle={battle} placeName={placeName} />}
      {selectedProvince > 0 && (
        <>
          <h2>{t('army.here')}</h2>
          {foreign.map((f) => (
            <p key={f.owner} className="muted" title={f.why} data-testid="foreign-here">{f.text}</p>
          ))}
          {here.length === 0 ? (
            foreign.length > 0 ? null :
            <p className="muted">{t('army.noneHere')}</p>
          ) : (
            <ul className="units">
              {here.map((u) => (
                <li key={u.id}>
                  <button className={u.id === unit?.id ? 'active' : ''} onClick={() => onPick(u.id)} data-testid="unit-row">
                    <span>{unitName(state, u)}</span>
                    <span className="muted">{countryName(state, u.owner)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {unit && rule && (
        <div className="unit" data-testid="unit-details">
          <h2>{t('army.selected')}</h2>
          <h1>{unitName(state, unit)}</h1>
          <dl>
            <dt>{t('army.country')}</dt>
            <dd>{countryName(state, unit.owner)}</dd>
            <dt>{t('ops.inArmy')}</dt>
            <dd data-testid="unit-army">{armyLabel || t('ops.noArmy')}</dd>
            <dt>{t('army.at')}</dt>
            <dd data-testid="unit-position">{placeName(unit.province)}</dd>
            <dt>{t('army.strength')}</dt>
            <dd>{t('army.strengthValue', { percent: Math.round(unit.strengthMilli / 10), men: rule.men.toLocaleString(locale()) })}</dd>
            {experience && (
              <div style={{ display: 'contents', cursor: 'help' }} title={t('army.experienceWhy', { gain: experience.gainHourlyMilli / 10, max: experience.maxBonusMilli / 10, now: Math.round(((unit.experienceMilli ?? 0) * experience.maxBonusMilli) / 10000) })}>
                <dt>{t('army.experience')}</dt>
                <dd data-testid="unit-experience">{t('army.experienceValue', { level: t(`army.experience.${Math.min(3, Math.floor((unit.experienceMilli ?? 0) / 250))}` as Parameters<typeof t>[0]), n: Math.round((unit.experienceMilli ?? 0) / 10) })}</dd>
              </div>
            )}
            <div style={{ display: 'contents', cursor: 'help' }} title={t('army.organisationWhy')}>
              <dt>{t('army.organisation')}</dt>
              <dd data-testid="unit-organisation">{t('army.percent', { n: Math.round(unit.organisationMilli / 10) })}</dd>
            </div>
            {supply && (
              <div
                style={{ display: 'contents', cursor: 'help' }}
                title={t('army.supplyWhy', {
                  place: placeName(unit.province),
                  capacity: tenths(supply.foreign ? Math.round((supply.capacityMilli * MILLI) / land.rules.supply.foreignGroundMilli) : supply.capacityMilli),
                  base: land.rules.supply.baseCapacity,
                  per: land.rules.supply.capacityPerInfrastructure,
                  infrastructure: supply.infrastructure,
                  port: supplyPortCapacity(state, land, unit.owner, supply.state) > 0 ? t('army.supplyPort', { n: land.rules.supply.portCapacity ?? 0 }) : '',
                  foreign: supply.foreign ? t('army.supplyForeign', { share: land.rules.supply.foreignGroundMilli / 10 }) : '',
                  link: (
                    supply.beachhead
                      ? t('army.supplyLink.beachhead', { share: Math.floor(supply.linkMilli / 10) })
                      : supply.link === 'sea'
                      ? t('army.supplyLink.sea', { home: portName(supply.homePort), far: supply.farPort ? portName(supply.farPort) : t('army.supplyBeach'), zones: supply.route.length, convoys: supply.convoys, owned: state.countries[unit.owner]?.convoys ?? 0, share: Math.floor(supply.linkMilli / 10) })
                      : supply.pocket
                        ? t('army.supplyLink.pocket', { share: Math.floor(supply.linkMilli / 10) })
                      : supply.link === 'none'
                        ? t('army.supplyLink.none', { share: Math.floor(supply.linkMilli / 10) })
                        : t('army.supplyLink.land')) + (supply.airMilli ? t('army.supplyAir', { n: tenths(supply.airMilli) }) : ''),
                  formations: supply.formations,
                  demand: tenths(supply.demandMilli),
                  percent: Math.floor(supply.supplyMilli / 10),
                  low: land.rules.supply.lowSupplyMilli / 10,
                  attrition: land.rules.supply.attritionDailyMilli / 10,
                  floor: Math.floor((land.rules.supply.attritionFloorMilli ?? 0) / 10),
                  reinforce: land.rules.supply.reinforceDailyMilli / 10,
                })}
              >
                <dt>{t('army.supply')}</dt>
                <dd data-testid="unit-supply" className={supply.supplyMilli < land.rules.supply.lowSupplyMilli ? 'bad' : ''}>{t('army.percent', { n: Math.floor(supply.supplyMilli / 10) })}</dd>
              </div>
            )}
            <div style={{ display: 'contents', cursor: 'help' }} title={t('army.designWhy', { org: land.rules.designs.relinkOrganisationMilli / 10 })}>
              <dt>{t('army.design')}</dt>
              <dd>
                {mine ? (
                  <select value={unit.formation} onChange={(e) => onDesign(e.target.value)} data-testid="unit-design">
                    {[...Object.keys(land.rules.standardFormations).sort(), ...sortedIds(state.templates).filter((id) => state.templates[id]!.owner === player)].map((id) => (
                      <option key={id} value={id}>{designName(state, id)}</option>
                    ))}
                  </select>
                ) : designName(state, unit.formation)}
              </dd>
            </div>
            <dt>{t('army.width')}</dt>
            <dd>{rule.width}</dd>
            <div style={{ display: 'contents', cursor: 'help' }} title={t('army.attackWhy')}>
              <dt>{t('army.attack')}</dt>
              <dd data-testid="unit-attack">{t('army.attackValue', { soft: rule.attack, hard: rule.hardAttack ?? 0 })}</dd>
              <dt>{t('army.defence')}</dt>
              <dd>{rule.defence}</dd>
              <dt>{t('army.armour')}</dt>
              <dd>{t('army.armourValue', { hard: Math.floor((rule.hardnessMilli ?? 0) / 10), pierce: Math.floor((rule.piercingMilli ?? 0) / 10) })}</dd>
            </div>
            <dt>{t('army.speed')}</dt>
            <dd>{t('army.speedValue', { km: rule.speedKmPerDay })}</dd>
            <dt>{t('army.orders')}</dt>
            <dd data-testid="unit-orders">
              {unit.path.length === 0 ? t('army.standing') : t('army.marchingTo', { place: placeName(unit.path[unit.path.length - 1]!) })}
            </dd>
            {unit.path.length > 0 && (
              <>
                <dt>{t('army.arrives')}</dt>
                <dd data-testid="unit-eta">{duration(hoursToArrive(land, unit, state))}</dd>
              </>
            )}
            {step && (
              <div
                style={{ display: 'contents', cursor: 'help' }}
                title={t('army.stepWhy', {
                  km: step.km,
                  speed: rule.speedKmPerDay,
                  base: (step.baseHoursMilli / MILLI).toFixed(1),
                  terrain: t(`terrain.${step.terrain}` as TextKey),
                  terrainFactor: factor(step.terrainCostMilli),
                  river: step.river === 'greatRiver' ? t('army.stepGreatRiver', { factor: factor(step.riverCostMilli) }) : step.river ? t('army.stepRiver', { factor: factor(step.riverCostMilli) }) : t('army.stepNoRiver'),
                  total: Math.ceil(step.hoursMilli / MILLI),
                })}
              >
                <dt>{t('army.nextStep')}</dt>
                <dd>{t('army.nextStepValue', { done: Math.floor(unit.progressMilli / MILLI), total: Math.ceil(step.hoursMilli / MILLI) })}</dd>
              </div>
            )}
          </dl>
          {mine ? (
            <>
              <div className="build">
                <button disabled={selectedProvince === 0 || selectedProvince === unit.province} title={noPlace} onClick={() => onMarch(selectedProvince)} data-testid="unit-march">
                  {t('army.marchHere')}
                </button>
                <button disabled={unit.path.length === 0} title={unit.path.length === 0 ? wt('why.notMarching') : ''} onClick={onStop}>{t('army.stop')}</button>
                {land.rules.redeploy && onByTrain && (
                  <button className={byTrain ? 'active' : ''} aria-pressed={byTrain} onClick={onByTrain} title={t('army.byTrainTip', { perLevel: land.rules.redeploy.kmPerInfrastructure ?? land.rules.redeploy.kmPerDay, max: land.rules.redeploy.kmPerDay })} data-testid="unit-by-train">
                    {t(byTrain ? 'army.byTrainOn' : 'army.byTrainOff')}
                  </button>
                )}
              </div>
              {(unit.railSteps ?? 0) > 0 && <p className="note" data-testid="unit-on-train">{t('army.onTrain', { steps: unit.railSteps! })}</p>}
              {land.rules.landings && (
                <div className="build">
                  {landing ? (
                    <>
                      <p data-testid="unit-landing">{t(landing.storm !== undefined ? 'landing.storming' : landing.by === 'sea' ? 'landing.preparingSea' : landing.by === 'ship' ? 'landing.sailing' : 'landing.preparingAir', { place: placeName(landing.target), time: duration(Math.max(0, landing.readyHour - state.hour)) })}</p>
                      <button onClick={onCancelLanding}>{t('landing.cancel')}</button>
                    </>
                  ) : (
                    <>
                      <button disabled={selectedProvince === 0 || selectedProvince === unit.province} onClick={() => onLand('sea')} title={tipFor(noPlace, t('landing.seaWhy', { days: land.rules.landings.seaPrepDays, convoys: land.rules.landings.convoysPerLanding, ratio: Math.floor((land.rules.landings.navalSuperiorityMilli ?? 1000) / 10) }))} data-testid="unit-land-sea">
                        {t('landing.sea')}
                      </button>
                      {land.rules.landings.ship && state.ports.includes(unit.province) && (
                        <button disabled={selectedProvince === 0 || selectedProvince === unit.province || !state.ports.includes(selectedProvince)} onClick={() => onLand('ship')} title={tipFor(noPlace || (!state.ports.includes(selectedProvince) && wt('why.needPort')), t('landing.shipWhy', { days: land.rules.landings.ship.prepDays, km: land.rules.landings.ship.kmPerDay, convoys: land.rules.landings.ship.convoys, org: Math.floor(land.rules.landings.ship.arriveOrgMilli / 10), lost: Math.floor(land.rules.landings.ship.sunkStrengthMilli / 10) }))} data-testid="unit-sail">
                          {t('landing.ship')}
                        </button>
                      )}
                      {land.rules.landings.paratroopers.includes(unit.formation) && (
                        <button disabled={selectedProvince === 0 || selectedProvince === unit.province} onClick={() => onLand('air')} title={tipFor(noPlace, t('landing.airWhy', { days: land.rules.landings.airPrepDays, km: land.rules.landings.dropRangeKm, air: Math.floor((land.rules.landings.airSuperiorityMilli ?? 0) / 10) }))} data-testid="unit-land-air">
                          {t('landing.air')}
                        </button>
                      )}
                    </>
                  )}
                </div>
              )}
              <p className="hint">{t('army.hint')}</p>
            </>
          ) : (
            <p className="hint">{t('army.notYours')}</p>
          )}
        </div>
      )}
    </section>
  );
}

/** A battle as it stands: who fights whom, who is ahead, and what each side brings. */
export function BattleReport({ state, land, player, battle, placeName }: { state: GameState; land: LandData; player: string; battle: Battle; placeName: (province: number) => string }) {
  const everyone = (side: BattleSide) => [...side.engaged, ...side.reserve].map((id) => state.units[id]).filter((u) => u !== undefined);
  const names = (side: BattleSide) => [...new Set(everyone(side).map((u) => u.owner))].map((id) => countryName(state, id)).join(', ');
  const left = (side: BattleSide) => everyone(side).reduce((n, u) => n + u.organisationMilli, 0);
  const a = left(battle.attackers), d = left(battle.defenders);
  const share = a + d > 0 ? Math.round((a * 100) / (a + d)) : 50;
  const ahead = share >= 55 ? battle.attackers : share <= 45 ? battle.defenders : undefined;
  const standing = ahead ? wt('battle.ahead', { names: names(ahead), n: ahead === battle.attackers ? share : 100 - share }) : wt('battle.even');
  const inIt = (side: BattleSide) => everyone(side).some((u) => u.owner === player);
  const tone = !ahead || (!inIt(battle.attackers) && !inIt(battle.defenders)) ? 'hint' : inIt(ahead) ? 'good' : 'bad';
  return (
    <div className="unit battle" data-testid="battle">
      <h2>{t('battle.title', { place: placeName(battle.province) })}</h2>
      <p className="hint" style={{ marginBottom: 6 }}>{t('battle.width', { terrain: t(`terrain.${battle.terrain}` as TextKey), width: battle.width })}{battle.night && <span data-testid="battle-night" title={t('battle.nightWhy', { attack: Math.abs(land.rules.combat.night?.attackMilli ?? 0) / 10, air: Math.abs(land.rules.combat.night?.airMilli ?? 0) / 10 })}>{' '}{t('battle.night')}</span>}{battle.flankProvinces > 0 && ` ${t('battle.flank', { n: battle.flankProvinces + 1, width: battle.attackWidth, bonus: Math.floor(((battle.attackWidth - battle.width) * 100) / Math.max(1, battle.width)), base: battle.width })}`}</p>
      <p className={tone} data-testid="battle-standing" title={wt('battle.standingWhy')}>{standing}</p>
      <Side label={wt('battle.attackers', { names: names(battle.attackers) })} side={battle.attackers} foe={battle.defenders} state={state} cap={land.rules.combat.maxBonusMilli ?? 0} />
      <Side label={wt('battle.defenders', { names: names(battle.defenders) })} side={battle.defenders} foe={battle.attackers} state={state} cap={land.rules.combat.maxBonusMilli ?? 0} />
      {battle.defenders.engaged.length === 0 && <p className="hint">{t('battle.swept')}</p>}
    </div>
  );
}

const percent = (milli: number) => `${milli > 0 ? '+' : milli < 0 ? '−' : ''}${Math.abs(milli) / 10}%`;

/** One side of a battle. Hover for how each formation's strength was reached. */
function Side({ label, side, foe, state, cap }: { label: string; side: BattleSide; foe: BattleSide; state: GameState; cap: number }) {
  const vsArmour = side.lines.length > 0 ? Math.floor(side.lines.reduce((n, l) => n + l.hardMilli, 0) / side.lines.length) : 0;
  const why = side.lines
    .map((line) => {
      const u = state.units[line.unit];
      return t('battle.line', { name: u ? unitName(state, u) : line.unit, base: line.base, terrain: percent(line.terrainMilli), river: percent(line.riverMilli), fort: line.fortMilli ? t('battle.fort', { fort: percent(line.fortMilli) }) : '', dig: line.digMilli ? t('battle.dig', { dig: percent(line.digMilli) }) : '', stack: (line.stackMilli ? t('battle.stack', { stack: percent(line.stackMilli) }) : '') + (line.nightMilli ? t('battle.nightLine', { night: percent(line.nightMilli) }) : '') + (line.seaMilli ? t('battle.seaLine', { sea: percent(line.seaMilli) }) : ''), supply: Math.floor(line.supplyMilli / 10), plan: line.planMilli ? t('battle.plan', { plan: percent(line.planMilli) }) : '', cap: line.capMilli ? t('battle.cap', { cap: percent(cap), cut: percent(line.capMilli) }) : '', hard: line.hardMilli ? t('battle.hard', { cut: percent(line.hardMilli) }) : '', power: line.power });
    })
    .join('\n');
  return (
    <p className="battle-side" title={why}>
      <strong>{label}</strong>
      <span>{t('battle.side', { power: side.power, n: side.engaged.length, reserve: side.reserve.length })}</span>
      {side.intelMilli > 0 && <span className="good" data-testid="battle-codes" title={t('battle.codesWhy', { n: side.intelMilli / 10 })}>{t('battle.codes', { n: side.intelMilli / 10 })}</span>}
      {side.air.points > 0 && <span className="muted" data-testid="battle-air" title={t('battle.airWhy', { points: side.air.points, share: Math.floor(side.air.shareMilli / 10) })}>{t('battle.air', { n: side.air.milli / 10 })}</span>}
      {side.antiAirMilli > 0 && <span className="muted">{t('battle.antiAir', { n: Math.floor(side.antiAirMilli / 10) })}</span>}
      {side.lowAirMilli > 0 && <span className="bad" data-testid="battle-low-air" title={t('battle.lowAirWhy', { share: Math.floor(side.air.shareMilli / 10), low: Math.floor((LAND_RULES.combat.lowAirShareBelowMilli ?? 0) / 10), most: Math.floor((LAND_RULES.combat.lowAirPowerLossMilli ?? 0) / 10) })}>{t('battle.lowAir', { n: Math.floor(side.lowAirMilli / 10) })}</span>}
      {vsArmour < 0 && <span className="bad" data-testid="battle-vs-armour" title={t('battle.vsArmourWhy', { hard: Math.floor(foe.hardnessMilli / 10) })}>{t('battle.vsArmour', { n: Math.round(vsArmour / 10) })}</span>}
      {side.fieldAntiAirMilli > 0 && <span className="muted">{t('battle.fieldAntiAir', { n: Math.floor(side.fieldAntiAirMilli / 10) })}</span>}
      {side.armourMilli > 0 && <span className="muted" data-testid="battle-armour" title={t('battle.armourWhy', { hard: Math.floor(side.hardnessMilli / 10), pierce: Math.floor(side.piercingMilli / 10) })}>{t('battle.armour', { n: Math.floor(side.armourMilli / 10) })}</span>}
      {side.fortuneMilli !== 0 && <span className={side.fortuneMilli > 0 ? 'good' : 'bad'} data-testid="battle-fortune" title={t('battle.fortuneWhy', { hours: LAND_RULES.combat.fortune?.hours ?? 0, most: Math.floor((LAND_RULES.combat.fortune?.milli ?? 0) / 10) })}>{t(side.fortuneMilli > 0 ? 'battle.fortuneGood' : 'battle.fortuneBad', { n: Math.round(Math.abs(side.fortuneMilli) / 10) })}</span>}
      {side.shorePoints > 0 && <span className="good" data-testid="battle-shore" title={t('battle.shoreWhy', { points: side.shorePoints, most: Math.floor((LAND_RULES.combat.shoreBombardment?.maxMilli ?? 0) / 10) })}>{t('battle.shore', { n: Math.floor(foe.shoreMilli / 10) })}</span>}
      {side.breakthroughMilli > 0 && <span className="good" data-testid="battle-breakthrough" title={t('battle.breakthroughWhy', { most: Math.floor((LAND_RULES.combat.breakthrough?.maxCutMilli ?? 0) / 10) })}>{t('battle.breakthrough', { n: Math.floor(side.breakthroughMilli / 10) })}</span>}
      {side.nightAirMilli < 0 && <span className="muted">{t('battle.nightAir', { n: Math.floor(-side.nightAirMilli / 10) })}</span>}
      {side.orgLossMilli > 0 && <span className="muted">{t('battle.loss', { n: side.orgLossMilli / 10 })}</span>}
    </p>
  );
}
