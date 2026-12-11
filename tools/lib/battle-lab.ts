// The battle lab: one battle for one province, set up by hand and fought many times with different
// dice, to see who wins how often, how long it takes and what it costs. The battle is fought by the
// game's own rules on the real map: two countries, the ground chosen to order, nothing else in the world.
import { RULES } from '../../src/game/setup';
import {
  HOURS_PER_DAY,
  MILLI,
  applyCommand,
  controllerOf,
  createInitialState,
  currentBattles,
  formationRule,
  grantStartingResearch,
  hourOfYearStart,
  openWar,
  researchBonus,
  stepHour,
  weatherOf,
  type Battle,
  type GameState,
  type LandData,
  type UnitState,
} from '../../src/sim';
import { mean, meanRange, median, percentile, shareRange } from './numbers';
import type { World } from './world';

export interface LabSide {
  /** Whose soldiers these are: their research and equipment count. */
  country: string;
  /** How many of each Formation design, by design ID (`infantry`, `armour`, ...). */
  formations: Record<string, number>;
  /** Strength, organisation and battle experience at the start, in percent. 100, 100 and 0 when left out. */
  strengthPercent?: number;
  organisationPercent?: number;
  experiencePercent?: number;
  /** Also knows every land technology dated up to this year (doctrines left out: they are choices). */
  techYear?: number;
  /** Technologies known on top, by ID. */
  techs?: string[];
}

export interface LabScenario {
  id: string;
  name: string;
  /** The ground being attacked. */
  terrain: string;
  /** What the attackers must cross: 0 nothing, 1 a river, 2 a great river. */
  river?: 0 | 1 | 2;
  /** Fort level on the defenders' ground. */
  forts?: number;
  /** Road level of both sides' states (sets how many formations can be supplied). The best roads when left out, so supply only matters when asked for. */
  infrastructure?: number;
  /** The weather over the battle. Clear when left out. */
  weather?: 'clear' | 'mud' | 'snow';
  /** Days the defenders have stood still and dug in before the attack. */
  dugInDays?: number;
  /** Provinces the attackers come from (more than one earns the flanking bonus). 1 when left out. */
  attackFrom?: number;
  /** The battle is called a draw after this many days. 30 when left out. */
  maxDays?: number;
  attacker: LabSide;
  defender: LabSide;
}

export interface LabGround {
  target: number;
  from: number[];
  month: number;
}

export interface LabRun {
  seed: number;
  winner: 'attacker' | 'defender' | 'draw';
  hours: number;
  /** Share of starting strength lost, 0 to 1, averaged over the side's formations. */
  attackerLoss: number;
  defenderLoss: number;
  /** Men lost, from the designs' full strength. */
  attackerMen: number;
  defenderMen: number;
  /**
   * How it went for the attackers, from -1 to 1: when they win, the share of their organisation they
   * had left; when the defenders hold, minus the share the defenders had left. Near zero was a close thing.
   */
  margin: number;
}

export interface LabResult {
  scenario: LabScenario;
  ground: LabGround;
  runs: LabRun[];
  attackerWins: number;
  defenderWins: number;
  draws: number;
  /** The attackers' share of wins and the range it most likely lies in. */
  winShare: number;
  winRange: { low: number; high: number };
  hours: { mean: number; median: number; p10: number; p90: number };
  attackerLoss: { mean: number; low: number; high: number };
  defenderLoss: { mean: number; low: number; high: number };
  attackerMen: number;
  defenderMen: number;
  /** The average margin (see `LabRun.margin`). */
  margin: number;
  /** The first hour of fighting as the game works it out: each side's strength with its causes. */
  opening: Battle | null;
}

const countOf = (side: LabSide) => Object.values(side.formations).reduce((n, x) => n + x, 0);

/** Finds ground on the real map that fits the scenario: a province of the wanted terrain with enough neighbours across the wanted river. */
export function findGround(world: World, scenario: LabScenario): LabGround {
  const { land } = world;
  const river = scenario.river ?? 0;
  const wantFrom = scenario.attackFrom ?? 1;
  const weather = scenario.weather ?? 'clear';
  const probe = createInitialState({ seed: 1, countries: [] });
  for (let target = 1; target < land.terrain.length; target++) {
    if (land.terrain[target] !== scenario.terrain || !land.state[target]) continue;
    const home = land.state[target]!;
    // The defenders need somewhere to fall back to, or a lost battle destroys them.
    if ((land.provincesOfState[home]?.length ?? 0) < 2) continue;
    const from: number[] = [];
    const neighbours = land.neighbours[target]!;
    for (let i = 0; i < neighbours.length && from.length < wantFrom; i++) {
      const n = neighbours[i]!;
      if (!land.state[n] || land.state[n] === home) continue;
      // All the attackers start in one state, so they share one supply line and nothing but the flanking differs.
      if (from.length > 0 && land.state[n] !== land.state[from[0]!]) continue;
      // The river is read from the attackers' side, as the battle does.
      if (land.river[n]![land.neighbours[n]!.indexOf(target)] !== river) continue;
      from.push(n);
    }
    if (from.length < wantFrom) continue;
    let month = 0;
    for (const m of [6, 7, 5, 8, 4, 9, 3, 10, 2, 11, 1, 12]) {
      if (weatherOf(probe, land, target, m) === weather) { month = m; break; }
    }
    if (month === 0) continue;
    return { target, from, month };
  }
  throw new Error(`No ground on the map fits "${scenario.id}": ${scenario.terrain}, river ${river}, ${weather}, attacked from ${wantFrom} province(s)`);
}

function know(state: GameState, side: LabSide): void {
  const rules = RULES.research;
  if (!rules) return;
  const research = state.countries[side.country]!.research;
  const add = (id: string) => { if (!research.done.includes(id)) research.done.push(id); };
  if (side.techYear !== undefined) for (const t of rules.techs) if (t.branch === 'land' && t.year <= side.techYear) add(t.id);
  for (const id of side.techs ?? []) {
    if (!rules.techs.some((t) => t.id === id)) throw new Error(`Unknown technology "${id}"`);
    add(id);
  }
  research.done.sort();
  research.bonus = researchBonus(rules, research.done);
}

/** The two-country world with the formations in place and the attack ordered. */
export function setUpBattle(world: World, scenario: LabScenario, ground: LabGround, seed: number): { state: GameState; attackers: UnitState[]; defenders: UnitState[] } {
  const { land } = world;
  const a = scenario.attacker.country, d = scenario.defender.country;
  if (a === d) throw new Error(`"${scenario.id}": the two sides must be different countries`);
  const country = (id: string, capital: number) => {
    const row = world.scenario.countries.find((c) => c.id === id);
    if (!row) throw new Error(`"${scenario.id}": unknown country ${id}`);
    return { ...row, capital };
  };
  const stateRow = (id: string, owner: string, forts: number) => {
    const row = world.scenario.states.find((s) => s.id === id)!;
    const { forts: _f, ...rest } = row as typeof row & { forts?: number };
    return { ...rest, owner, core: owner, infrastructure: scenario.infrastructure ?? RULES.buildings.infrastructure.maxLevel, ...(forts > 0 ? { forts } : {}) };
  };
  const attackStates = [...new Set(ground.from.map((p) => land.state[p]!))];
  const units: { owner: string; formation: string; province: number }[] = [];
  let turn = 0;
  for (const formation of Object.keys(scenario.attacker.formations).sort()) {
    for (let i = 0; i < scenario.attacker.formations[formation]!; i++) units.push({ owner: a, formation, province: ground.from[turn++ % ground.from.length]! });
  }
  for (const formation of Object.keys(scenario.defender.formations).sort()) {
    for (let i = 0; i < scenario.defender.formations[formation]!; i++) units.push({ owner: d, formation, province: ground.target });
  }
  const state = createInitialState({
    seed,
    countries: [country(a, ground.from[0]!), country(d, ground.target)],
    states: [...attackStates.map((id) => stateRow(id, a, 0)), stateRow(land.state[ground.target]!, d, scenario.forts ?? 0)],
    units,
  });
  if (RULES.research) grantStartingResearch(state, RULES.research);
  know(state, scenario.attacker);
  know(state, scenario.defender);
  // The middle of the chosen month, so the weather is the one asked for.
  state.hour = hourOfYearStart(1936) + ((ground.month - 1) * 30 + 14) * HOURS_PER_DAY;
  state.startHour = state.hour;
  const all = Object.values(state.units);
  for (const u of all) {
    if (!formationRule(state, land, u.formation)) throw new Error(`"${scenario.id}": unknown Formation design "${u.formation}"`);
    const side = u.owner === a ? scenario.attacker : scenario.defender;
    u.strengthMilli = Math.round((side.strengthPercent ?? 100) * 10);
    u.organisationMilli = Math.round((side.organisationPercent ?? 100) * 10);
    if (side.experiencePercent) u.experienceMilli = Math.round(side.experiencePercent * 10);
    const dig = land.rules.combat.digIn;
    if (u.owner === d && dig && scenario.dugInDays) u.dugInMilli = Math.min(dig.maxMilli, scenario.dugInDays * dig.dailyMilli);
  }
  openWar(state, a, d);
  const attackers = all.filter((u) => u.owner === a), defenders = all.filter((u) => u.owner === d);
  for (const u of attackers) applyCommand(state, { type: 'unit.move', country: a, unit: u.id, path: [ground.target] }, RULES, land);
  return { state, attackers, defenders };
}

/** Fights the battle once with the given dice. */
export function fightOnce(world: World, scenario: LabScenario, ground: LabGround, seed: number): LabRun {
  const { land } = world;
  const { state, attackers, defenders } = setUpBattle(world, scenario, ground, seed);
  const a = scenario.attacker.country;
  const before = (list: UnitState[]) => list.map((u) => ({ id: u.id, strength: u.strengthMilli, men: formationRule(state, land, u.formation)!.men }));
  const start = { attackers: before(attackers), defenders: before(defenders) };
  const limit = (scenario.maxDays ?? 30) * HOURS_PER_DAY;
  let hours = 0;
  let winner: LabRun['winner'] = 'draw';
  while (hours < limit) {
    stepHour(state, [], RULES, land);
    hours++;
    const holding = defenders.some((u) => state.units[u.id]?.province === ground.target);
    if (!holding || controllerOf(state, land, ground.target) === a) { winner = 'attacker'; break; }
    if (!attackers.some((u) => (state.units[u.id]?.path.length ?? 0) > 0)) { winner = 'defender'; break; }
  }
  const lost = (list: { id: string; strength: number; men: number }[]) => {
    let share = 0, men = 0;
    for (const u of list) {
      const now = state.units[u.id]?.strengthMilli ?? 0;
      share += (u.strength - now) / Math.max(1, u.strength);
      men += Math.round((u.men * (u.strength - now)) / MILLI);
    }
    return { share: share / Math.max(1, list.length), men };
  };
  const al = lost(start.attackers), dl = lost(start.defenders);
  const orgLeft = (list: UnitState[]) => list.reduce((n, u) => n + (state.units[u.id]?.organisationMilli ?? 0), 0) / Math.max(1, list.length) / MILLI;
  const margin = winner === 'attacker' ? orgLeft(attackers) : winner === 'defender' ? -orgLeft(defenders) : orgLeft(attackers) - orgLeft(defenders);
  return { seed, winner, hours, attackerLoss: al.share, defenderLoss: dl.share, attackerMen: al.men, defenderMen: dl.men, margin };
}

/** Fights the battle `runs` times, with seeds counting up from `seed`, and sums it up. */
export function fightMany(world: World, scenario: LabScenario, runs: number, seed = 1): LabResult {
  const ground = findGround(world, scenario);
  const list: LabRun[] = [];
  for (let i = 0; i < runs; i++) list.push(fightOnce(world, scenario, ground, seed + i));
  const opening = currentBattles(setUpBattle(world, scenario, ground, seed).state, world.land)[0] ?? null;
  const attackerWins = list.filter((r) => r.winner === 'attacker').length;
  const defenderWins = list.filter((r) => r.winner === 'defender').length;
  const hours = list.map((r) => r.hours);
  const range = (values: number[]) => ({ mean: mean(values), ...meanRange(values) });
  return {
    scenario,
    ground,
    runs: list,
    attackerWins,
    defenderWins,
    draws: runs - attackerWins - defenderWins,
    winShare: attackerWins / Math.max(1, runs),
    winRange: shareRange(attackerWins, runs),
    hours: { mean: mean(hours), median: median(hours), p10: percentile(hours, 0.1), p90: percentile(hours, 0.9) },
    attackerLoss: range(list.map((r) => r.attackerLoss)),
    defenderLoss: range(list.map((r) => r.defenderLoss)),
    attackerMen: mean(list.map((r) => r.attackerMen)),
    defenderMen: mean(list.map((r) => r.defenderMen)),
    margin: mean(list.map((r) => r.margin)),
    opening,
  };
}

export const sideText = (side: LabSide) => Object.keys(side.formations).sort().map((f) => `${side.formations[f]} ${f}`).join(' + ');
export const formationsIn = (side: LabSide) => countOf(side);
