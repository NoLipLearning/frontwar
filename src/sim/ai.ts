import { checkAtomicStrike, withinKm } from './air';
import type { Command } from './commands';
import { arsenalTotals, type EconomyRules } from './economy';
import { atWar, canEnter, controllerOf, findPath, type LandData, type UnitState } from './land';
import { baseHolder, findSeaPath, fleetAttack, type FleetState } from './navy';
import { sortedIds, type CountryId, type GameState } from './state';
import { availableTechs, chosenPath, researchSlots, type ResearchRules } from './research';
import type { ProvinceId } from './world';

/**
 * The computer's handling of armies. It only ever produces commands, the same ones a
 * player gives, so it cannot do anything a player could not, and a recorded game
 * replays without running it again.
 */

/** How far, in provinces, a formation looks for somewhere to fight. */
const SEARCH_DEPTH = 14;
/** A formation rests until it has this much organisation back. */
const READY_ORGANISATION_MILLI = 600;
/** Attackers wanted for each defender before an attack goes in. */
const ODDS = 2;

/** The nearest province held by an enemy, and the province from which it would be entered. */
function nearestEnemyGround(state: GameState, land: LandData, unit: UnitState): { target: ProvinceId; from: ProvinceId } | null {
  const seen = new Set<ProvinceId>([unit.province]);
  let frontier = [unit.province];
  for (let depth = 0; depth < SEARCH_DEPTH && frontier.length > 0; depth++) {
    const next: ProvinceId[] = [];
    for (const at of frontier) {
      // Neighbour lists are in ID order, so the first find is the same on every machine.
      for (const n of land.neighbours[at]!) {
        if (seen.has(n) || !canEnter(state, land, unit.owner, n)) continue;
        seen.add(n);
        if (controllerOf(state, land, n) !== unit.owner) return { target: n, from: at };
        next.push(n);
      }
    }
    frontier = next;
  }
  return null;
}

/** Orders for one country's idle formations for the coming day. Empty when it is at peace. */
export function planArmyOrders(state: GameState, land: LandData, country: CountryId): Command[] {
  if (!state.wars.some((w) => w.startsWith(`${country}|`) || w.endsWith(`|${country}`))) return [];
  const mine: UnitState[] = [];
  const enemiesAt = new Map<ProvinceId, number>();
  const committed = new Map<ProvinceId, number>();
  for (const id of Object.keys(state.units).sort()) {
    const unit = state.units[id]!;
    if (unit.owner === country) {
      mine.push(unit);
      const goal = unit.path[unit.path.length - 1];
      if (goal !== undefined) committed.set(goal, (committed.get(goal) ?? 0) + 1);
    } else if (atWar(state, country, unit.owner)) {
      enemiesAt.set(unit.province, (enemiesAt.get(unit.province) ?? 0) + 1);
    }
  }
  const commands: Command[] = [];
  // Formations waiting next to a defended province, by that province, so they can go in together.
  const waiting = new Map<ProvinceId, UnitState[]>();
  for (const unit of mine) {
    if (unit.path.length > 0 || unit.organisationMilli < READY_ORGANISATION_MILLI) continue;
    const found = nearestEnemyGround(state, land, unit);
    if (!found) continue;
    const defenders = enemiesAt.get(found.target) ?? 0;
    if (found.from !== unit.province) {
      // Not at the front yet: march up to it.
      const path = findPath(state, land, country, unit.formation, unit.province, found.from);
      if (path && path.length > 0) commands.push({ type: 'unit.move', country, unit: unit.id, path });
    } else if (defenders === 0) {
      commands.push({ type: 'unit.move', country, unit: unit.id, path: [found.target] });
    } else {
      const list = waiting.get(found.target);
      if (list) list.push(unit);
      else waiting.set(found.target, [unit]);
    }
  }
  for (const target of [...waiting.keys()].sort((a, b) => a - b)) {
    const ready = waiting.get(target)!;
    if (ready.length + (committed.get(target) ?? 0) < ODDS * (enemiesAt.get(target) ?? 0)) continue;
    for (const unit of ready) commands.push({ type: 'unit.move', country, unit: unit.id, path: [target] });
  }
  return commands;
}

/** Arsenals a country needs before the computer spares some for atomic bombs. */
const ATOMIC_MIN_ARSENALS = 20;
/** Share of its Arsenals, in thousandths, the computer puts on atomic bombs. */
const ATOMIC_ARSENAL_SHARE_MILLI = 100;

/**
 * The computer's handling of industry, for now only this:
 * - Arsenals that make nothing are put to work on infantry equipment, so its armies can be rebuilt.
 * - A country that has researched a weapon needing research (the atomic bomb) and has the industry
 *   to spare moves a tenth of its first line's Arsenals onto making it.
 */
export function planEconomyOrders(state: GameState, country: CountryId, arsenals: Record<CountryId, number> = arsenalTotals(state), rules?: EconomyRules): Command[] {
  const own = state.countries[country];
  const total = arsenals[country] ?? 0;
  if (!own || total === 0) return [];
  if (own.production.length === 0) {
    return [
      { type: 'production.addLine', country, equipment: 'infantry_kit' },
      { type: 'production.setArsenals', country, index: 0, arsenals: total },
    ];
  }
  const commands: Command[] = [];
  if (rules && total >= ATOMIC_MIN_ARSENALS && own.production.length < rules.maxProductionLines) {
    for (const id of Object.keys(rules.equipment).sort()) {
      const needs = rules.equipment[id]!.requires;
      if (!needs || !own.research.done.includes(needs) || own.production.some((l) => l.equipment === id)) continue;
      const first = own.production[0]!;
      const share = Math.floor((total * ATOMIC_ARSENAL_SHARE_MILLI) / 1000);
      if (share <= 0 || first.arsenals < share) break;
      const index = own.production.length;
      commands.push({ type: 'production.setArsenals', country, index: 0, arsenals: first.arsenals - share });
      commands.push({ type: 'production.addLine', country, equipment: id });
      commands.push({ type: 'production.setArsenals', country, index, arsenals: share });
      break;
    }
  }
  return commands;
}

/**
 * The computer's atomic strikes: with a bomb in store, at war, it sends the first carrier wing
 * in range against the enemy state with the most industry (Arsenals count double). One a day.
 */
export function planAtomicOrders(state: GameState, land: LandData, country: CountryId): Command[] {
  const atomic = land.air?.atomic;
  if (!atomic || (state.countries[country]?.stockpile[atomic.equipment] ?? 0) < 1) return [];
  const enemies = sortedIds(state.countries).filter((other) => other !== country && atWar(state, country, other));
  if (enemies.length === 0) return [];
  const targets = sortedIds(state.states)
    .map((id) => state.states[id]!)
    .filter((s) => enemies.includes(s.owner) && s.workshops + s.arsenals > 0)
    .sort((a, b) => b.workshops + 2 * b.arsenals - (a.workshops + 2 * a.arsenals) || (a.id < b.id ? -1 : 1));
  const carriers = sortedIds(state.wings).map((id) => state.wings[id]!).filter((w) => w.owner === country && atomic.carriers.includes(w.type) && w.planes >= atomic.minPlanes);
  for (const target of targets) {
    for (const wing of carriers) {
      if (checkAtomicStrike(state, land, country, wing.id, target.id) === '') return [{ type: 'wing.atomicStrike', country, wing: wing.id, target: target.id }];
    }
  }
  return [];
}

/** How many sea zones away a fleet at sea looks for an enemy fleet to attack. */
const FLEET_SEARCH_ZONES = 4;

/**
 * The computer's handling of fleets.
 * - At peace, fleets at sea go home.
 * - At war, fleets with fighting ships put to sea off their base, sail for the nearest
 *   enemy fleet they outgun within a few zones, and run for port from one that outguns them two to one.
 */
export function planFleetOrders(state: GameState, land: LandData, country: CountryId): Command[] {
  const rules = land.navy;
  if (!rules) return [];
  const commands: Command[] = [];
  const mine = sortedIds(state.fleets).map((id) => state.fleets[id]!).filter((f) => f.owner === country);
  if (mine.length === 0) return [];
  const enemies = sortedIds(state.countries).filter((other) => other !== country && atWar(state, country, other));
  const goHome = (fleet: FleetState) => {
    if (fleet.dockAt !== fleet.base && state.navalBases[fleet.base] !== undefined && baseHolder(state, land.state, fleet.base) === country) {
      commands.push({ type: 'fleet.rebase', country, fleet: fleet.id, base: fleet.base });
    }
  };
  if (enemies.length === 0) {
    for (const fleet of mine) if (fleet.sea !== 0 && fleet.dockAt === 0) goHome(fleet);
    return commands;
  }
  // Attack strength at sea by zone, mine and the enemy's.
  const friendly = new Map<number, number>(), hostile = new Map<number, number>();
  for (const id of sortedIds(state.fleets)) {
    const f = state.fleets[id]!;
    if (f.sea === 0) continue;
    if (f.owner === country) friendly.set(f.sea, (friendly.get(f.sea) ?? 0) + fleetAttack(rules, f, state));
    else if (enemies.includes(f.owner)) hostile.set(f.sea, (hostile.get(f.sea) ?? 0) + fleetAttack(rules, f, state));
  }
  for (const fleet of mine) {
    const attack = fleetAttack(rules, fleet, state);
    if (attack === 0 || land.seaOf[fleet.base] === 0) continue;
    if (fleet.sea === 0) {
      commands.push({ type: 'fleet.sail', country, fleet: fleet.id, path: [] });
      continue;
    }
    const here = hostile.get(fleet.sea) ?? 0;
    if (here > (friendly.get(fleet.sea) ?? 0) * 2) { goHome(fleet); continue; }
    if (here > 0 || fleet.path.length > 0) continue;
    // Look outwards zone by zone for an enemy this fleet outguns.
    const seen = new Set<number>([fleet.sea]);
    let frontier = [fleet.sea], target = 0;
    for (let depth = 0; depth < FLEET_SEARCH_ZONES && target === 0 && frontier.length > 0; depth++) {
      const next: number[] = [];
      for (const at of frontier) {
        for (const n of land.seaNeighbours[at] ?? []) {
          if (seen.has(n)) continue;
          seen.add(n);
          next.push(n);
          const there = hostile.get(n) ?? 0;
          if (target === 0 && there > 0 && there < attack + (friendly.get(n) ?? 0)) target = n;
        }
      }
      frontier = next;
    }
    const path = target ? findSeaPath(land, fleet.sea, target) : null;
    if (path && path.length > 0) commands.push({ type: 'fleet.sail', country, fleet: fleet.id, path });
  }
  return commands;
}

/**
 * The computer's handling of air wings.
 * - At peace, every wing rests.
 * - At war, each wing flies over the busiest state within its range where its country's formations
 *   and the enemy's are in contact: fighters for air superiority, the rest in support of the army.
 */
export function planAirOrders(state: GameState, land: LandData, country: CountryId): Command[] {
  const rules = land.air;
  if (!rules) return [];
  const mine = sortedIds(state.wings).map((id) => state.wings[id]!).filter((w) => w.owner === country);
  if (mine.length === 0) return [];
  const commands: Command[] = [];
  const enemies = sortedIds(state.countries).filter((other) => atWar(state, country, other));
  if (enemies.length === 0) {
    for (const wing of mine) if (wing.mission !== 'rest') commands.push({ type: 'wing.mission', country, wing: wing.id, mission: 'rest', target: '' });
    return commands;
  }
  const own = land.stateIds.map(() => 0), hostile = land.stateIds.map(() => 0);
  for (const id of Object.keys(state.units)) {
    const unit = state.units[id]!;
    const at = land.stateIndex[land.state[unit.province]!]!;
    if (unit.owner === country) own[at]!++;
    else if (enemies.includes(unit.owner)) hostile[at]!++;
  }
  // States where the two armies touch, busiest first.
  const fronts: { id: string; score: number }[] = [];
  land.stateIds.forEach((id, i) => {
    if (own[i] === 0 && hostile[i] === 0) return;
    const near = land.stateNeighbours[i]!;
    const contact = (own[i]! > 0 && (hostile[i]! > 0 || near.some((n) => hostile[n]! > 0))) || (hostile[i]! > 0 && near.some((n) => own[n]! > 0));
    if (contact) fronts.push({ id, score: own[i]! + hostile[i]! });
  });
  fronts.sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1));
  for (const wing of mine) {
    const rule = rules.planes[wing.type];
    const mission = rule?.missions[0];
    const front = rule && mission && wing.planes > 0 ? fronts.find((f) => withinKm(land, wing.base, f.id, rule.rangeKm)) : undefined;
    if (front && mission) {
      if (wing.mission !== mission || wing.target !== front.id) commands.push({ type: 'wing.mission', country, wing: wing.id, mission, target: front.id });
    } else if (wing.mission !== 'rest') {
      commands.push({ type: 'wing.mission', country, wing: wing.id, mission: 'rest', target: '' });
    }
  }
  return commands;
}

/**
 * The computer's intelligence service. In war it watches the first enemy in ID order and, with a
 * bureau, works to break that enemy's codes. At peace it keeps what it has. It never changes the
 * budget it started with.
 */
export function planIntelOrders(state: GameState, country: CountryId): Command[] {
  const me = state.countries[country];
  if (!me) return [];
  const enemy = sortedIds(state.countries).find((id) => atWar(state, country, id));
  if (!enemy) return [];
  const orders: Command[] = [];
  if (me.intelFocus !== enemy) orders.push({ type: 'intel.focus', country, target: enemy });
  if (me.intelBureau > 0 && me.decryptTarget === '' && (me.codesBroken[enemy] ?? 0) === 0) orders.push({ type: 'intel.decrypt', country, target: enemy });
  return orders;
}

/**
 * Research for a country the computer plays: fill every free slot with the earliest technology
 * it can start, branches in the order the rules give, keeping to the doctrine paths set for the
 * country (the first path in the rules when none is set).
 */
export function planResearchOrders(state: GameState, rules: ResearchRules, country: CountryId, totals?: Record<CountryId, number>): Command[] {
  const research = state.countries[country]?.research;
  if (!research) return [];
  const free = researchSlots(state, rules, country, totals).total - research.active.length;
  if (free <= 0) return [];
  const wanted = rules.ai.paths[country] ?? {};
  const firstPath = (group: string) => rules.techs.find((t) => t.path?.group === group)?.path?.name ?? '';
  const commands: Command[] = [];
  // Technologies the rules ask this country to put first, in their order, then the rest.
  const first = rules.ai.priority?.[country] ?? [];
  const rank = (id: string) => (first.includes(id) ? first.indexOf(id) : first.length);
  const options = availableTechs(state, rules, country);
  if (first.length > 0) options.sort((a, b) => rank(a.id) - rank(b.id));
  for (const tech of options) {
    if (commands.length >= free) break;
    if (tech.path) {
      const group = tech.path.group;
      // Always the same path per group, so two picks in one round can never clash.
      if (tech.path.name !== (chosenPath(state, rules, country, group) || wanted[group] || firstPath(group))) continue;
    }
    commands.push({ type: 'research.start', country, tech: tech.id });
  }
  return commands;
}
