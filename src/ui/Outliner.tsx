import { useState } from 'react';
import { armyOfUnits, projectCostMilli, sortedIds, type GameState, type LandData } from '../sim';
import { t, type TextKey } from './lang/en';
import { armyName, whyNoAttack } from './ArmiesPanel';
import { operationRoute, theatreOf } from './operationRoute';
import { projectName } from './buildTool';
import { RULES } from './useGame';
import { wt } from './lang/war.en';

interface Props {
  state: GameState;
  land?: LandData;
  player: string;
  stateName: (id: string) => string;
  onArmy: (id: string) => void;
  onFleet: (id: string) => void;
  /** Shows a place on the map (a province). */
  onPlace: (province: number) => void;
}

type Section = 'armies' | 'fleets' | 'wings' | 'building' | 'lines';

const pct = (milli: number) => `${Math.floor(milli / 10)}%`;
const name = (key: string) => (t as (k: TextKey) => string)(key as TextKey);

interface WingGroup { key: string; type: string; base: string; target: string; wings: number; planes: number; size: number }

/** Air wings of one type at one airfield on one mission, as one line: a big air force would otherwise fill the list. */
function wingGroups(wings: { type: string; base: string; target: string; planes: number; size: number }[]): WingGroup[] {
  const groups = new Map<string, WingGroup>();
  for (const w of wings) {
    const key = `${w.type}|${w.base}|${w.target}`;
    const g = groups.get(key) ?? { key, type: w.type, base: w.base, target: w.target, wings: 0, planes: 0, size: 0 };
    g.wings++;
    g.planes += w.planes;
    g.size += w.size;
    groups.set(key, g);
  }
  return [...groups.values()];
}

/**
 * The outliner: a list down the side of everything the player commands and builds, each with how
 * it stands, and a click to find it. Sections fold away.
 */
export function Outliner({ state, land, player, stateName, onArmy, onFleet, onPlace }: Props) {
  const [shut, setShut] = useState<Partial<Record<Section, boolean>>>({ lines: true });
  const country = state.countries[player];
  if (!country) return null;
  const firstProvince = (stateId: string) => land?.provincesOfState[stateId]?.[0] ?? 0;
  const armies = sortedIds(state.armies).map((id) => state.armies[id]!).filter((a) => a.owner === player);
  const inArmy = armyOfUnits(state);
  const loose = sortedIds(state.units).filter((id) => state.units[id]!.owner === player && !inArmy.has(id)).length;
  // Worked out only while an offensive runs: whether it can get to the enemy at all.
  const theatre = land && armies.some((a) => a.executing) ? theatreOf(state, land, player) : undefined;
  const stuck = (a: (typeof armies)[number]) => (theatre && land && a.executing ? whyNoAttack(state, a, operationRoute(state, land, a, theatre)) : '');
  const fleets = sortedIds(state.fleets).map((id) => state.fleets[id]!).filter((f) => f.owner === player);
  const wings = sortedIds(state.wings).map((id) => state.wings[id]!).filter((w) => w.owner === player);
  const section = (key: Section, count: number, body: React.ReactNode) => (
    <div className="outliner-section">
      <button className="outliner-head" aria-expanded={!shut[key]} onClick={() => setShut({ ...shut, [key]: !shut[key] })}>
        {shut[key] ? '+' : '−'} {t(`outliner.${key}` as TextKey)} <small>{count}</small>
      </button>
      {!shut[key] && <ul>{body}</ul>}
    </div>
  );
  return (
    <aside className="outliner panel" aria-label={t('outliner.title')} data-testid="outliner">
      {section('armies', armies.length, <>
        {armies.map((a) => {
          const units = a.units.map((u) => state.units[u]).filter((u) => u !== undefined);
          const org = units.length > 0 ? Math.floor(units.reduce((n, u) => n + u.organisationMilli, 0) / units.length) : 0;
          const fighting = units.some((u) => u.lastCombatHour >= 0 && u.lastCombatHour >= state.hour - 2);
          return (
            <li key={a.id} className={`outliner-army${fighting ? ' fighting' : ''}`}>
              <button className="link" title={t('outliner.armyWhy', { plan: name(`outliner.plan.${a.plan}`), org: pct(org) })} onClick={() => { onArmy(a.id); if (units[0]) onPlace(units[0].province); }}>
                {armyName(a)}
              </button>
              <small> {t('ops.formations', { n: a.units.length })}{fighting ? ` · ${t('outliner.fighting')}` : ''}{a.executing ? (stuck(a) ? <span className="bad" title={stuck(a)}> · {wt('outliner.stuck')}</span> : ` · ${t('outliner.attacking')}`) : ''}</small>
              <div className="bar"><div style={{ width: pct(org) }} /></div>
            </li>
          );
        })}
        {loose > 0 && <li className="muted">{t('outliner.loose', { n: loose })}</li>}
      </>)}
      {section('fleets', fleets.length, fleets.map((f) => {
        let ships = 0;
        for (const k in f.ships) ships += f.ships[k]!;
        return (
          <li key={f.id}>
            <button className="link" onClick={() => { onFleet(f.id); onPlace(f.base); }}>{t('outliner.fleet', { n: ships })}</button>
            <small> {f.sea > 0 ? t('outliner.atSea') : t('outliner.inPort')}{f.damage > 0 ? ` · ${t('outliner.damaged')}` : ''}</small>
          </li>
        );
      }))}
      {section('wings', wings.length, wingGroups(wings).map((g) => (
        <li key={g.key}>
          <button className="link" title={t('outliner.wingGroupWhy', { n: g.wings, planes: g.planes, size: g.size })} onClick={() => onPlace(firstProvince(g.base))}>{t('outliner.wingGroup', { n: g.wings, type: name(`plane.${g.type}`) })} {g.planes}/{g.size}</button>
          <small> {stateName(g.base)}{g.target ? ` → ${stateName(g.target)}` : ''}</small>
        </li>
      )))}
      {section('building', country.construction.length, country.construction.map((c, i) => (
        <li key={`${c.state}-${i}`}>
          <button className="link" onClick={() => onPlace(firstProvince(c.state))}>{projectName(c)}</button>
          <small> {stateName(c.state)} · {Math.min(100, Math.floor((c.progressMilli * 100) / Math.max(1, projectCostMilli(state, RULES, player, c))))}%</small>
        </li>
      )))}
      {section('lines', country.production.length, country.production.map((l, i) => (
        <li key={`${l.equipment}-${i}`} title={t('outliner.lineWhy', { arsenals: l.arsenals, efficiency: pct(l.efficiencyMilli) })}>
          {name(`equipment.${l.equipment}`)} <small>{t('outliner.arsenals', { n: l.arsenals })}</small>
        </li>
      )))}
    </aside>
  );
}
