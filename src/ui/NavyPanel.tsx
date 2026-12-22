import { Brief3Icon } from './Brief3Icon';
import { NAVAL_MISSIONS, afterBombing, canMine, checkRefit, fitGap, radarOver, refitCost, seaWeather, carrierCapacity, carrierPlanes, enemyMines, fleetAntiAir, fleetDry, fleetFuel, fleetSize, freeAdmirals, hoursToPort, minesOf, samePlace, type Command, type FleetState, type GameState, type LandData, type NavalMission, type SeaBattle, shipWorkDaily, yardSlots } from '../sim';
import { duration } from './ArmyPanel';
import { t, type TextKey } from './lang/en';
import { NAVY_RULES, RULES } from './useGame';
import { wt } from './lang/war.en';
import { firstReason, plainReason, tipFor } from './refusals';
import { countryName } from './names';

const CLASSES = Object.keys(NAVY_RULES.classes);
export const shipList = (fleet: FleetState) =>
  CLASSES.filter((id) => fleet.ships[id]).map((id) => `${fleet.ships[id]} ${t(`ship.${id}${fleet.ships[id] === 1 ? '' : '.many'}` as TextKey)}`).join(', ');

/** Where a fleet is and what it is doing, in one line. */
export function fleetStatus(fleet: FleetState, land: LandData | undefined, seaName: (id: number) => string, baseName: (p: number) => string): string {
  if (fleet.sea === 0 && (fleet.mission ?? 'none') !== 'none') return wt('fleet.inPortMission', { base: baseName(fleet.base) });
  if (fleet.sea === 0) return t('fleet.inPort', { base: baseName(fleet.base) });
  if (fleet.path.length === 0) return t('fleet.atSea', { sea: seaName(fleet.sea) });
  const time = land ? duration(hoursToPort(land, fleet)) : '';
  return fleet.dockAt ? t('fleet.sailingToBase', { base: baseName(fleet.dockAt), time }) : t('fleet.sailingTo', { sea: seaName(fleet.path[fleet.path.length - 1]!), time });
}

interface Props {
  state: GameState;
  land: LandData;
  player: string;
  /** The sea zone picked on the map, or 0. */
  sea: number;
  /** Fleets out in that zone. */
  here: FleetState[];
  fleet: FleetState | undefined;
  seaName: (id: number) => string;
  baseName: (province: number) => string;
  onPick: (id: string) => void;
  onSail: (sea: number) => void;
  onHalt: () => void;
  battle: SeaBattle | undefined;
  /** Gives the selected fleet an order (mission, admiral, split, merge). */
  onOrder: (command: Command) => void;
}

/** Days a refit of a fleet would take with the most of the country's Shipyards one ship can use. */
function refitDays(state: GameState, player: string, fleet: FleetState): number {
  let yards = 0;
  for (const id in state.states) if (state.states[id]!.owner === player) yards += state.states[id]!.shipyards ?? 0;
  const cost = refitCost(NAVY_RULES, (kind) => RULES.trade?.ships[kind]?.costMilli ?? 0, fleet);
  const daily = RULES.trade ? shipWorkDaily(RULES.trade, Math.min(yards, RULES.trade.maxYardsPerShip ?? Infinity)) : 0;
  return daily > 0 ? Math.ceil(cost / daily) : 0;
}

/** Days until a refit under way is done, at the yards it has now; -1 while it waits for a yard. */
export function refitDaysLeft(state: GameState, fleet: FleetState): number {
  const queue = state.countries[fleet.owner]?.shipQueue ?? [];
  const at = queue.findIndex((item) => item.fleet === fleet.id);
  if (at < 0 || !RULES.trade) return -1;
  const cost = (item: { kind: string; costMilli?: number }) => item.costMilli ?? RULES.trade!.ships[item.kind]?.costMilli ?? 0;
  let yards = 0;
  for (const id in state.states) if (state.states[id]!.owner === fleet.owner) yards += afterBombing(state.states[id]!.shipyards ?? 0, state.states[id]!.bombedMilli);
  const building = queue.filter((item) => item.progressMilli < cost(item));
  const mine = yardSlots(RULES.trade, yards, building.length)[building.indexOf(queue[at]!)] ?? 0;
  const daily = shipWorkDaily(RULES.trade, mine, state.countries[fleet.owner]!.industryMilli);
  return daily > 0 ? Math.ceil((cost(queue[at]!) - queue[at]!.progressMilli) / daily) : -1;
}

/** The weather in a sea zone, with what it does. */
function SeaWeatherLine({ state, land, sea }: { state: GameState; land: LandData; sea: number }) {
  const weather = seaWeather(state, land, sea);
  const w = NAVY_RULES.weather!;
  const effect = weather === 'calm' ? undefined : w.effects[weather];
  const why = effect
    ? t(`sea.weatherWhy.${weather}` as TextKey, { gunnery: -effect.gunneryMilli / 10, air: -effect.airMilli / 10, raid: -effect.raidMilli / 10, days: w.periodDays })
    : t('sea.weatherWhy.calm', { days: w.periodDays });
  return <p className={weather === 'storm' ? 'bad' : 'muted'} title={why} data-testid="sea-weather">{t(`sea.weather.${weather}` as TextKey)}</p>;
}

/** How up to date the fleet's ships are with the country's research. */
function RefitRow({ state, fleet }: { state: GameState; fleet: FleetState }) {
  const gap = fitGap(state, fleet);
  const days = fleet.refitting ? refitDaysLeft(state, fleet) : 0;
  return (
    <>
      <dt>{t('fleet.refitTitle')}</dt>
      <dd data-testid="fleet-fit" className={gap > 0 ? 'bad' : ''} title={t('fleet.fitWhy')}>
        {fleet.refitting ? (days >= 0 ? wt('fleet.inYardsDays', { days }) : wt('fleet.inYardsWaiting')) : gap > 0 ? t('fleet.fitBehind', { percent: Math.round(gap / 10) }) : t('fleet.fitCurrent')}
      </dd>
    </>
  );
}

const stars = (n: number) => '★'.repeat(n) + '☆'.repeat(Math.max(0, 5 - n));

/** The admiral leading the fleet, and the means to appoint another. */
function AdmiralRow({ fleet }: { fleet: FleetState }) {
  const a = NAVY_RULES.admirals;
  const admiral = fleet.admiral;
  const why = a ? t('admiral.why', { attack: a.skillAttackMilli / 10, defence: a.skillDefenceMilli / 10, convoy: a.skillConvoyMilli / 10, days: a.skillDays.join(', ') }) : '';
  return (
    <>
      <dt>{t('admiral.title')}</dt>
      <dd data-testid="fleet-admiral" title={why}>
        {admiral ? `${admiral.name} ${stars(admiral.skill)}` : t('admiral.none')}
        {admiral?.traits?.length ? <span className="muted"> {admiral.traits.map((id, i) => <span key={id}>{i > 0 ? ', ' : ''}<Brief3Icon id={`trait-${id}`} />{t(`admiral.trait.${id}` as TextKey)}</span>)}</span> : null}
      </dd>
    </>
  );
}

/** The fleet's mission and area, and buttons to change them. */
function MissionRow({ fleet, seaName }: { fleet: FleetState; seaName: (id: number) => string }) {
  if (!NAVY_RULES.missions) return null;
  const mission = fleet.mission ?? 'none';
  const area = fleet.area ?? [];
  return (
    <>
      <dt>{t('mission.title')}</dt>
      <dd data-testid="fleet-mission" title={t(`mission.${mission}.why` as TextKey)}>
        {t(`mission.${mission}` as TextKey)}
        {area.length > 0 && <span className="muted"> {t('mission.area', { zones: area.map(seaName).join(', ') })}</span>}
      </dd>
    </>
  );
}

/** Orders for one of the player's fleets: admiral, mission and its area. */
function FleetOrders({ state, land, fleet, sea, onOrder }: { state: GameState; land: LandData; fleet: FleetState; sea: number; onOrder: (c: Command) => void }) {
  const m = NAVY_RULES.missions;
  const admiral = fleet.admiral;
  const free = freeAdmirals(state, land, fleet.owner);
  const mission = fleet.mission ?? 'none';
  const here = fleet.sea || land.seaOf[fleet.base] || 0;
  const area = fleet.area ?? [];
  const order = (next: NavalMission, zones: number[]) => onOrder({ type: 'fleet.mission', country: fleet.owner, fleet: fleet.id, mission: next, area: next === 'none' ? [] : zones });
  const startArea = area.length > 0 ? area : [sea > 0 ? sea : here].filter((z) => z > 0);
  const mines = NAVY_RULES.mines;
  const usable = (k: NavalMission) => k === 'none' || ((k !== 'mines' || (mines && canMine(mines, fleet, 'lay'))) && (k !== 'sweep' || (mines && canMine(mines, fleet, 'sweep'))));
  return (
    <>
      {(free.length > 0 || admiral) && (
        <div className="build">
          <select value="" onChange={(e) => e.target.value && onOrder({ type: 'fleet.admiral', country: fleet.owner, fleet: fleet.id, name: e.target.value === '-' ? '' : e.target.value })} data-testid="fleet-appoint">
            <option value="">{t('admiral.appoint')}</option>
            {free.map((r) => <option key={r.name} value={r.name}>{`${r.name} ${stars(r.skill)}`}</option>)}
            {admiral && <option value="-">{t('admiral.relieve')}</option>}
          </select>
        </div>
      )}
      {m && (
        <>
          <h2>{t('mission.title')}</h2>
          <div className="build mission-buttons">
            {NAVAL_MISSIONS.filter(usable).map((k) => (
              <button key={k} className={k === mission ? 'active' : ''} disabled={k !== 'none' && startArea.length === 0} title={tipFor(k !== 'none' && startArea.length === 0 && wt('why.pickSea'), t(`mission.${k}.why` as TextKey))} onClick={() => order(k, startArea)} data-testid={`mission-${k}`}>
                <Brief3Icon id={`mission-${k}`} />{t(`mission.${k}` as TextKey)}
              </button>
            ))}
          </div>
          {mission !== 'none' && (
            <div className="build">
              <button disabled={sea <= 0 || area.includes(sea) || area.length >= m.maxAreaZones} title={firstReason([sea <= 0, wt('why.pickSea')], [area.includes(sea), wt('why.inArea')], [area.length >= m.maxAreaZones, wt('why.areaFull', { max: m.maxAreaZones })])} onClick={() => order(mission, [...area, sea])} data-testid="mission-add-zone">{t('mission.addZone')}</button>
              <button disabled={sea <= 0 || !area.includes(sea) || area.length <= 1} title={firstReason([sea <= 0, wt('why.pickSea')], [!area.includes(sea), wt('why.notInArea')], [area.length <= 1, wt('why.lastZone')])} onClick={() => order(mission, area.filter((z) => z !== sea))}>{t('mission.removeZone')}</button>
            </div>
          )}
          <p className="hint">{t('mission.hint', { max: m.maxAreaZones })}</p>
        </>
      )}
    </>
  );
}

/** The picked sea zone with the fleets in it, and the details and orders of the selected fleet. */
export function NavyPanel({ state, land, player, sea, here, fleet, seaName, baseName, onPick, onSail, onHalt, battle, onOrder }: Props) {
  const mine = fleet?.owner === player;
  const partners = fleet && mine ? Object.keys(state.fleets).sort().map((id) => state.fleets[id]!).filter((f) => f.id !== fleet.id && f.owner === player && samePlace(f, fleet)) : [];
  const subs = fleet?.ships.submarine ?? 0;
  return (
    <section className="panel army" data-testid="navy-panel">
      {sea > 0 && (
        <>
          <h1 data-testid="sea-name">{seaName(sea)}</h1>
          <p className="sub">{t('sea.zone')}</p>
          {NAVY_RULES.weather && <SeaWeatherLine state={state} land={land} sea={sea} />}
          {radarOver(state, land, player, sea) > 0 && (
            <p className="muted" title={t('sea.radarWhy', { detection: (NAVY_RULES.missions?.radarDetectionPerLevelMilli ?? 0) / 10 })} data-testid="sea-radar">
              {t('sea.radar', { level: radarOver(state, land, player, sea) })}
            </p>
          )}
          {NAVY_RULES.mines && (minesOf(state, sea, player) > 0 || enemyMines(state, sea, player) > 0) && (
            <p className={enemyMines(state, sea, player) > 0 ? 'bad' : 'muted'} title={t('sea.minesWhy', { per: NAVY_RULES.mines.damagePer1000, max: NAVY_RULES.mines.maxPerZone })} data-testid="sea-mines">
              {t('sea.mines', { own: minesOf(state, sea, player), enemy: enemyMines(state, sea, player) })}
            </p>
          )}
          <h2>{t('sea.fleetsHere')}</h2>
          {here.length === 0 ? (
            <p className="muted">{t('sea.noneHere')}</p>
          ) : (
            <ul className="units">
              {here.map((f) => (
                <li key={f.id}>
                  <button className={f.id === fleet?.id ? 'active' : ''} onClick={() => onPick(f.id)} data-testid="fleet-row">
                    <span>{t('navy.ships', { n: fleetSize(f) })}</span>
                    <span className="muted">{countryName(state, f.owner)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {fleet && (
        <div className="unit" data-testid="fleet-details">
          <h2>{t('fleet.selected')}</h2>
          <h1>{t('fleet.name', { n: Number(fleet.id.slice(1)) })}</h1>
          <dl>
            <dt>{t('army.country')}</dt>
            <dd>{countryName(state, fleet.owner)}</dd>
            <dt>{t('fleet.ships')}</dt>
            <dd>{shipList(fleet)}</dd>
            <dt>{t('fleet.where')}</dt>
            <dd data-testid="fleet-status">{fleetStatus(fleet, land, seaName, baseName)}</dd>
            <dt>{t('fleet.fuel')}</dt>
            <dd data-testid="fleet-fuel" title={t('fleet.fuelWhy')}>
              {t('fleet.fuelDaily', { n: fleetFuel(NAVY_RULES, fleet) })}
              {mine && fleetDry(NAVY_RULES, fleet, state) ? ` ${t('fleet.fuelOut')}` : ''}
            </dd>
            {carrierCapacity(NAVY_RULES, fleet) > 0 && (
              <>
                <dt>{t('fleet.carrierAir')}</dt>
                <dd data-testid="fleet-carrier-air" className={carrierPlanes(NAVY_RULES, fleet) < carrierCapacity(NAVY_RULES, fleet) ? 'bad' : ''} title={t('fleet.carrierAirWhy', { per: NAVY_RULES.carrierAir?.planesPerCarrier ?? 0, refill: (NAVY_RULES.carrierAir?.refillDailyMilli ?? 0) / 10 })}>
                  {t('fleet.carrierAirValue', { n: carrierPlanes(NAVY_RULES, fleet), max: carrierCapacity(NAVY_RULES, fleet) })}
                </dd>
              </>
            )}
            <dt>{t('fleet.antiAir')}</dt>
            <dd title={t('fleet.antiAirWhy')}>{fleetAntiAir(NAVY_RULES, fleet)}</dd>
            <dt>{t('fleet.home')}</dt>
            <dd>{baseName(fleet.base)}</dd>
            {NAVY_RULES.refit && mine && <RefitRow state={state} fleet={fleet} />}
            <AdmiralRow fleet={fleet} />
            <MissionRow fleet={fleet} seaName={seaName} />
          </dl>
          {mine && <FleetOrders state={state} land={land} fleet={fleet} sea={sea} onOrder={onOrder} />}
          {mine && NAVY_RULES.refit && !fleet.refitting && (
            <div className="build">
              <button disabled={checkRefit(state, land, fleet) !== ''} data-testid="fleet-refit"
                title={plainReason(checkRefit(state, land, fleet), 'fleet.refit') || t('fleet.refitWhy', { share: NAVY_RULES.refit.costMilli / 10, days: refitDays(state, player, fleet), level: NAVY_RULES.refit.minBaseLevel })}
                onClick={() => onOrder({ type: 'fleet.refit', country: player, fleet: fleet.id })}>
                {t('fleet.refit')}
              </button>
            </div>
          )}
          {mine && (
            <div className="build">
              <button disabled={subs === 0 || subs === fleetSize(fleet)} title={tipFor(firstReason([subs === 0, wt('why.noSubs')], [subs === fleetSize(fleet), wt('why.onlySubs')]), t('fleet.splitSubsWhy'))} onClick={() => onOrder({ type: 'fleet.split', country: player, fleet: fleet.id, ships: { submarine: subs } })} data-testid="fleet-split-subs">{t('fleet.splitSubs')}</button>
              <button disabled={fleetSize(fleet) < 2} title={tipFor(fleetSize(fleet) < 2 && wt('why.oneShip'), t('fleet.splitHalfWhy'))} onClick={() => {
                const ships: Record<string, number> = {};
                for (const k of Object.keys(fleet.ships).sort()) ships[k] = Math.floor(fleet.ships[k]! / 2);
                if (Object.values(ships).every((n) => n === 0)) ships[Object.keys(fleet.ships).sort()[0]!] = 1;
                onOrder({ type: 'fleet.split', country: player, fleet: fleet.id, ships });
              }} data-testid="fleet-split-half">{t('fleet.splitHalf')}</button>
              {partners.map((p) => (
                <button key={p.id} title={t('fleet.mergeWhy')} onClick={() => onOrder({ type: 'fleet.merge', country: player, fleet: fleet.id, into: p.id })} data-testid="fleet-merge">
                  {t('fleet.mergeInto', { n: Number(p.id.slice(1)) })}
                </button>
              ))}
            </div>
          )}
          {mine ? (
            <>
              <div className="build">
                <button disabled={sea <= 0 || sea === fleet.sea} title={firstReason([sea <= 0, wt('why.pickSea')], [sea === fleet.sea, wt('why.fleetHere')])} onClick={() => onSail(sea)} data-testid="fleet-sail">{t('fleet.sailHere')}</button>
                <button disabled={fleet.path.length === 0} title={fleet.path.length === 0 ? wt('why.notSailing') : ''} onClick={onHalt}>{t('army.stop')}</button>
              </div>
              <p className="hint">{t('fleet.hint')}</p>
            </>
          ) : (
            <p className="hint">{t('fleet.notYours')}</p>
          )}
        </div>
      )}
      {battle && (
        <div className="unit battle" data-testid="sea-battle">
          <h2>{t('seaBattle.title', { sea: seaName(battle.sea) })}</h2>
          {battle.sides.map((side) => (
            <p key={side.country} className="battle-side" title={t('seaBattle.why', { attack: side.attack, share: NAVY_RULES.battle.dailyHitsMilli / 10, hits: side.hits })}>
              <strong>{countryName(state, side.country)}</strong>
              <span>{t('seaBattle.side', { ships: side.ships, hits: side.hits })}</span>
            </p>
          ))}
          <p className="hint">{t('seaBattle.note', { destroyer: NAVY_RULES.classes.destroyer!.hull, battleship: NAVY_RULES.classes.battleship!.hull })}</p>
        </div>
      )}
    </section>
  );
}
