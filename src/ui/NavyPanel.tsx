import { carrierCapacity, carrierPlanes, fleetAntiAir, fleetDry, fleetFuel, fleetSize, hoursToPort, type FleetState, type GameState, type LandData, type SeaBattle } from '../sim';
import { duration } from './ArmyPanel';
import { t, type TextKey } from './lang/en';
import { NAVY_RULES } from './useGame';

const CLASSES = Object.keys(NAVY_RULES.classes);
export const shipList = (fleet: FleetState) =>
  CLASSES.filter((id) => fleet.ships[id]).map((id) => `${fleet.ships[id]} ${t(`ship.${id}${fleet.ships[id] === 1 ? '' : '.many'}` as TextKey)}`).join(', ');

/** Where a fleet is and what it is doing, in one line. */
export function fleetStatus(fleet: FleetState, land: LandData | undefined, seaName: (id: number) => string, baseName: (p: number) => string): string {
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
}

/** The picked sea zone with the fleets in it, and the details and orders of the selected fleet. */
export function NavyPanel({ state, land, player, sea, here, fleet, seaName, baseName, onPick, onSail, onHalt, battle }: Props) {
  const mine = fleet?.owner === player;
  return (
    <section className="panel army" data-testid="navy-panel">
      {sea > 0 && (
        <>
          <h1 data-testid="sea-name">{seaName(sea)}</h1>
          <p className="sub">{t('sea.zone')}</p>
          <h2>{t('sea.fleetsHere')}</h2>
          {here.length === 0 ? (
            <p className="muted">{t('sea.noneHere')}</p>
          ) : (
            <ul className="units">
              {here.map((f) => (
                <li key={f.id}>
                  <button className={f.id === fleet?.id ? 'active' : ''} onClick={() => onPick(f.id)} data-testid="fleet-row">
                    <span>{t('navy.ships', { n: fleetSize(f) })}</span>
                    <span className="muted">{state.countries[f.owner]?.name}</span>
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
            <dd>{state.countries[fleet.owner]?.name}</dd>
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
          </dl>
          {mine ? (
            <>
              <div className="build">
                <button disabled={sea <= 0 || sea === fleet.sea} onClick={() => onSail(sea)} data-testid="fleet-sail">{t('fleet.sailHere')}</button>
                <button disabled={fleet.path.length === 0} onClick={onHalt}>{t('army.stop')}</button>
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
              <strong>{state.countries[side.country]?.name}</strong>
              <span>{t('seaBattle.side', { ships: side.ships, hits: side.hits })}</span>
            </p>
          ))}
          <p className="hint">{t('seaBattle.note', { destroyer: NAVY_RULES.classes.destroyer!.hull, battleship: NAVY_RULES.classes.battleship!.hull })}</p>
        </div>
      )}
    </section>
  );
}
