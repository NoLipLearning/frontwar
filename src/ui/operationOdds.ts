import { MILLI, armyOfUnits, armyContacts, atWar, battleForecaster, estimatePower, frontContacts, holders, planningDailyMilli, planningMaxMilli, type ArmyState, type GameState, type LandData, type UnitState } from '../sim';

/** What an army's offensive would meet if it went in now, and how long its plan still needs. */
export interface OperationOdds {
  /** Places along the front where the army's formations face enemy ground. */
  fronts: number;
  /** Of those, where the army would attack at its aggression: its strength against what stands there. */
  goes: number;
  /** Strength the army can bring against the places it faces, and what stands in them. */
  attack: number;
  defence: number;
  /** Attack against defence in thousandths, or undefined when nothing defends. */
  ratioMilli: number | undefined;
  /** The ratio an army at this aggression asks for before it attacks a place. */
  neededMilli: number;
  /** Days until the plan is built up to its maximum, 0 when it is. */
  planDays: number;
}

/**
 * The odds as the army itself weighs them, by the reckoning `runOperations` uses for each place it
 * might attack. With `forecastOdds` that is the battle worked out beforehand (`battleForecaster`),
 * and the ratio is that of the best place; otherwise the rough strength sums. Changes nothing.
 */
export function operationOdds(state: GameState, land: LandData, army: ArmyState): OperationOdds | undefined {
  const ops = land.rules.operations;
  if (!ops || army.target === 0 || army.units.length === 0) return undefined;
  const held = holders(state, land);
  const contacts = frontContacts(state, land, army, armyContacts(state, land, held, army.owner));
  const armies = armyOfUnits(state);
  const mine = new Set(army.units);
  const needed = ops.oddsMilli[army.aggression];
  const at = new Map<number, { own: Set<number>; foes: UnitState[] }>();
  for (const c of contacts) {
    const entry = at.get(c.foe) ?? { own: new Set<number>(), foes: [] };
    entry.own.add(c.own);
    at.set(c.foe, entry);
  }
  const standing = new Map<number, UnitState[]>();
  for (const id in state.units) {
    const u = state.units[id]!;
    // Before the war, the formations of the country the front faces are the ones that would stand there.
    if (at.has(u.province) && (u.owner === army.enemy || atWar(state, army.owner, u.owner))) standing.set(u.province, [...(standing.get(u.province) ?? []), u]);
  }
  let attack = 0, defence = 0, goes = 0, fronts = 0;
  let best: number | undefined;
  const sides = new Set([army.owner]);
  for (const list of standing.values()) for (const u of list) sides.add(u.owner);
  const forecast = ops.forecastOdds ? battleForecaster(state, land, sides) : undefined;
  for (const foe of [...at.keys()].sort((a, b) => a - b)) {
    const entry = at.get(foe)!;
    const group = army.units.map((id) => state.units[id]!).filter((u) => u && entry.own.has(u.province));
    if (group.length === 0) continue;
    fronts++;
    const foes = (standing.get(foe) ?? []).filter((u) => !mine.has(u.id));
    if (forecast) {
      const odds = foes.length > 0 ? forecast(foe, group, foes) : undefined;
      if (odds !== undefined) best = Math.max(best ?? 0, odds);
      if (odds === undefined || army.aggression === 'bold' || odds >= needed) goes++;
      continue;
    }
    const a = estimatePower(state, land, group, foe, true, armies, new Set(group.map((u) => u.province)).size);
    const d = estimatePower(state, land, foes, foe, false, armies);
    attack += a;
    defence += d;
    if (d === 0 || army.aggression === 'bold' || a * MILLI >= d * needed) goes++;
  }
  const daily = planningDailyMilli(ops, army);
  const room = Math.max(0, planningMaxMilli(ops, army) - army.planningMilli);
  return { fronts, goes, attack, defence, ratioMilli: forecast ? best : defence > 0 ? Math.floor((attack * MILLI) / defence) : undefined, neededMilli: needed, planDays: daily > 0 ? Math.ceil(room / daily) : 0 };
}
