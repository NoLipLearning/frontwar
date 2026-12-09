import { MILLI, hoursToArrive, stepCost, type GameState, type LandData, type UnitState } from '../sim';
import { t, type TextKey } from './lang/en';

export const unitName = (unit: UnitState) => t('army.name', { kind: t(`formation.${unit.formation}` as TextKey), n: Number(unit.id.slice(1)) });

export const duration = (hours: number) => (hours >= 24 ? t('army.days', { d: Math.floor(hours / 24), h: hours % 24 }) : t('army.hours', { h: hours }));

const factor = (milli: number) => (milli / MILLI).toFixed(2);

interface Props {
  state: GameState;
  land: LandData;
  player: string;
  /** Formations standing in the selected province. */
  here: UnitState[];
  unit: UnitState | undefined;
  selectedProvince: number;
  placeName: (province: number) => string;
  onPick: (id: string) => void;
  onMarch: (province: number) => void;
  onStop: () => void;
}

/** Formations in the selected province, and the details and orders of the selected formation. */
export function ArmyPanel({ state, land, player, here, unit, selectedProvince, placeName, onPick, onMarch, onStop }: Props) {
  const rule = unit ? land.rules.formations[unit.formation] : undefined;
  const next = unit?.path[0];
  const step = unit && next !== undefined ? stepCost(land, unit.formation, unit.province, next) : null;
  const mine = unit?.owner === player;
  return (
    <section className="panel army" data-testid="army-panel">
      {selectedProvince > 0 && (
        <>
          <h2>{t('army.here')}</h2>
          {here.length === 0 ? (
            <p className="muted">{t('army.noneHere')}</p>
          ) : (
            <ul className="units">
              {here.map((u) => (
                <li key={u.id}>
                  <button className={u.id === unit?.id ? 'active' : ''} onClick={() => onPick(u.id)} data-testid="unit-row">
                    <span>{unitName(u)}</span>
                    <span className="muted">{state.countries[u.owner]?.name}</span>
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
          <h1>{unitName(unit)}</h1>
          <dl>
            <dt>{t('army.country')}</dt>
            <dd>{state.countries[unit.owner]?.name}</dd>
            <dt>{t('army.at')}</dt>
            <dd data-testid="unit-position">{placeName(unit.province)}</dd>
            <dt>{t('army.strength')}</dt>
            <dd>{t('army.strengthValue', { percent: Math.round(unit.strengthMilli / 10), men: rule.men.toLocaleString('en') })}</dd>
            <dt>{t('army.speed')}</dt>
            <dd>{t('army.speedValue', { km: rule.speedKmPerDay })}</dd>
            <dt>{t('army.orders')}</dt>
            <dd data-testid="unit-orders">
              {unit.path.length === 0 ? t('army.standing') : t('army.marchingTo', { place: placeName(unit.path[unit.path.length - 1]!) })}
            </dd>
            {unit.path.length > 0 && (
              <>
                <dt>{t('army.arrives')}</dt>
                <dd data-testid="unit-eta">{duration(hoursToArrive(land, unit))}</dd>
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
                <button disabled={selectedProvince === 0 || selectedProvince === unit.province} onClick={() => onMarch(selectedProvince)} data-testid="unit-march">
                  {t('army.marchHere')}
                </button>
                <button disabled={unit.path.length === 0} onClick={onStop}>{t('army.stop')}</button>
              </div>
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
