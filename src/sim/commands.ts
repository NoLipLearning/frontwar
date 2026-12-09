import { BUILDINGS, arsenalTotals, blendedEfficiency, freeSlots, queuedCount, type Building, type EconomyRules, type EquipmentId, type ResourceId } from './economy';
import { addUnit, atWar, canEnter, setMarching, stepCost, unitCount, warKey, type LandData, type UnitId } from './land';
import { airfieldCapacity, airfieldLoad, withinKm, type Mission, type WingId } from './air';
import { baseHolder, enterPort, findSeaPath, fleetSea, type FleetId } from './navy';
import { MILLI, type CountryId, type GameState, type StateId } from './state';
import type { ProvinceId, SeaId } from './world';

/**
 * Commands are the only way anything outside the simulation can change the game
 * (architecture rule 3). A command is plain data, so it can be saved, replayed,
 * and sent over the network for multiplayer.
 */
export type Command =
  | { type: 'country.spendMandate'; country: CountryId; amountMilli: number; reason: string }
  | { type: 'country.rename'; country: CountryId; name: string }
  | { type: 'construction.add'; country: CountryId; state: StateId; building: Building }
  | { type: 'construction.cancel'; country: CountryId; index: number }
  | { type: 'construction.move'; country: CountryId; from: number; to: number }
  | { type: 'production.addLine'; country: CountryId; equipment: EquipmentId }
  | { type: 'production.setArsenals'; country: CountryId; index: number; arsenals: number }
  | { type: 'production.removeLine'; country: CountryId; index: number }
  /** March along `path`: each province must touch the one before it. Use `findPath` to build it. */
  | { type: 'unit.move'; country: CountryId; unit: UnitId; path: ProvinceId[] }
  | { type: 'unit.stop'; country: CountryId; unit: UnitId }
  /** Open war at once. Justification, Alarm and allies arrive with the politics milestone. */
  | { type: 'diplomacy.declareWar'; country: CountryId; target: CountryId }
  /** Ends a war where it stands; each side keeps the ground it holds. A placeholder for peace deals. */
  | { type: 'diplomacy.makePeace'; country: CountryId; target: CountryId }
  /** Send a fleet to another naval base its country holds. It sails there by the shortest way and enters port. */
  | { type: 'fleet.rebase'; country: CountryId; fleet: FleetId; base: ProvinceId }
  /** Put to sea along `path`: each sea zone must touch the one before it. The fleet stays in the last one. An empty path halts it. */
  | { type: 'fleet.sail'; country: CountryId; fleet: FleetId; path: SeaId[] }
  /** Give an air wing a mission over a state within its range, or rest it (target ''). */
  | { type: 'wing.mission'; country: CountryId; wing: WingId; mission: Mission; target: StateId }
  /** Move an air wing to another airfield its country holds with room for it. A placeholder: it arrives at once. */
  | { type: 'wing.rebase'; country: CountryId; wing: WingId; base: StateId }
  /*
   * Cheats, for setting up a situation to test. They go through the queue like any command,
   * so replays still work. `GameSession.allowCheats` refuses them (it is off in multiplayer).
   * Amounts may be negative to take away; stocks never drop below zero.
   */
  | { type: 'cheat.equipment'; country: CountryId; equipment: EquipmentId; amount: number }
  | { type: 'cheat.resource'; country: CountryId; resource: ResourceId; amount: number }
  | { type: 'cheat.mandate'; country: CountryId; amount: number }
  | { type: 'cheat.convoys'; country: CountryId; amount: number }
  /** Hands a state to `country` at once, and clears its provinces of any occupation by that country. */
  | { type: 'cheat.giveState'; country: CountryId; state: StateId }
  /** Adds finished Workshops or Arsenals to one of `country`'s states, making room if needed. */
  | { type: 'cheat.build'; country: CountryId; state: StateId; building: 'workshop' | 'arsenal'; amount: number }
  /** Puts a new formation at full strength in a province. */
  | { type: 'cheat.spawn'; country: CountryId; formation: string; province: ProvinceId };

/** Largest amount one cheat may add or remove, so a typo cannot overflow a stockpile. */
export const CHEAT_MAX_AMOUNT = 1_000_000_000;

/** Whether a command is a cheat. Cheats are refused when cheats are off (multiplayer). */
export function isCheat(command: Command): boolean {
  return command.type.startsWith('cheat.');
}

/** A command with the game hour it takes effect and a sequence number that fixes its order. */
export interface ScheduledCommand {
  hour: number;
  seq: number;
  command: Command;
}

export type CommandResult = { ok: true } | { ok: false; reason: string };

/** Checks a command against the current state without changing anything. */
export function validateCommand(state: GameState, command: Command, rules: EconomyRules, land?: LandData): CommandResult {
  const country = state.countries[command.country];
  if (!country) return { ok: false, reason: `Unknown country ${command.country}` };
  switch (command.type) {
    case 'country.spendMandate':
      if (!Number.isInteger(command.amountMilli) || command.amountMilli <= 0) {
        return { ok: false, reason: 'Amount must be a positive whole number' };
      }
      if (country.mandateMilli < command.amountMilli) {
        return { ok: false, reason: 'Not enough mandate' };
      }
      return { ok: true };
    case 'country.rename':
      if (command.name.length === 0 || command.name.length > 60) {
        return { ok: false, reason: 'Name must be 1 to 60 characters' };
      }
      return { ok: true };
    case 'construction.add': {
      const target = state.states[command.state];
      if (!target) return { ok: false, reason: `Unknown state ${command.state}` };
      if (target.owner !== command.country) return { ok: false, reason: 'That state belongs to another country' };
      if (!BUILDINGS.includes(command.building)) return { ok: false, reason: 'Unknown building' };
      if (country.construction.length >= rules.maxQueueLength) return { ok: false, reason: 'The construction queue is full' };
      const rule = rules.buildings[command.building];
      if (rule.usesSlot && freeSlots(state, command.state) <= 0) return { ok: false, reason: 'No free building slots in that state' };
      if (rule.maxLevel > 0 && target.infrastructure + queuedCount(state, command.state, command.building) >= rule.maxLevel) {
        return { ok: false, reason: 'Already at the highest level' };
      }
      return { ok: true };
    }
    case 'construction.cancel':
      if (!Number.isInteger(command.index) || !country.construction[command.index]) return { ok: false, reason: 'No such building site' };
      return { ok: true };
    case 'construction.move':
      if (!Number.isInteger(command.from) || !Number.isInteger(command.to) || !country.construction[command.from] || !country.construction[command.to]) {
        return { ok: false, reason: 'No such building site' };
      }
      return { ok: true };
    case 'production.addLine':
      if (!rules.equipment[command.equipment]) return { ok: false, reason: 'Unknown equipment' };
      if (country.production.length >= rules.maxProductionLines) return { ok: false, reason: 'No room for another production line' };
      return { ok: true };
    case 'production.setArsenals': {
      const line = country.production[command.index];
      if (!Number.isInteger(command.index) || !line) return { ok: false, reason: 'No such production line' };
      if (!Number.isInteger(command.arsenals) || command.arsenals < 0) return { ok: false, reason: 'Arsenals must be a whole number, zero or more' };
      const others = country.production.reduce((sum, l) => sum + l.arsenals, 0) - line.arsenals;
      if (others + command.arsenals > (arsenalTotals(state)[command.country] ?? 0)) return { ok: false, reason: 'Not enough free Arsenals' };
      return { ok: true };
    }
    case 'production.removeLine':
      if (!Number.isInteger(command.index) || !country.production[command.index]) return { ok: false, reason: 'No such production line' };
      return { ok: true };
    case 'unit.move': {
      const unit = state.units[command.unit];
      if (!unit || unit.owner !== command.country) return { ok: false, reason: 'No such formation' };
      if (!land) return { ok: false, reason: 'There is no map to march on' };
      if (!Array.isArray(command.path) || command.path.length === 0) return { ok: false, reason: 'No destination' };
      if (command.path.length > land.rules.maxPathLength) return { ok: false, reason: 'That march is too long for one order' };
      let at = unit.province;
      for (const next of command.path) {
        if (!Number.isInteger(next) || !stepCost(land, unit.formation, at, next)) return { ok: false, reason: 'The route is broken' };
        if (!canEnter(state, land, command.country, next)) return { ok: false, reason: 'Formations can only enter their own ground or that of a country they are at war with' };
        at = next;
      }
      return { ok: true };
    }
    case 'unit.stop': {
      const unit = state.units[command.unit];
      if (!unit || unit.owner !== command.country) return { ok: false, reason: 'No such formation' };
      return { ok: true };
    }
    case 'diplomacy.declareWar':
      if (!state.countries[command.target] || command.target === command.country) return { ok: false, reason: 'No such country to declare war on' };
      if (atWar(state, command.country, command.target)) return { ok: false, reason: 'Already at war' };
      return { ok: true };
    case 'diplomacy.makePeace':
      if (!atWar(state, command.country, command.target)) return { ok: false, reason: 'Not at war with that country' };
      return { ok: true };
    case 'fleet.rebase': {
      const fleet = state.fleets[command.fleet];
      if (!fleet || fleet.owner !== command.country) return { ok: false, reason: 'No such fleet' };
      if (!land) return { ok: false, reason: 'The map is not loaded' };
      if (state.navalBases[command.base] === undefined) return { ok: false, reason: 'There is no naval base there' };
      if (baseHolder(state, land.state, command.base) !== command.country) return { ok: false, reason: 'That naval base is held by another country' };
      if (fleet.base === command.base && fleet.sea === 0) return { ok: false, reason: 'The fleet is already there' };
      if (findSeaPath(land, fleetSea(land, fleet), land.seaOf[command.base] ?? 0) === null) return { ok: false, reason: 'There is no way there by sea' };
      return { ok: true };
    }
    case 'fleet.sail': {
      const fleet = state.fleets[command.fleet];
      if (!fleet || fleet.owner !== command.country) return { ok: false, reason: 'No such fleet' };
      if (!land?.navy) return { ok: false, reason: 'The map is not loaded' };
      if (command.path.length > land.navy.maxSeaPathLength) return { ok: false, reason: 'That route is too long' };
      let at = fleetSea(land, fleet);
      if (at === 0) return { ok: false, reason: 'The fleet\'s base has no way out to sea' };
      for (const next of command.path) {
        if (!Number.isInteger(next) || !(land.seaNeighbours[at] ?? []).includes(next)) return { ok: false, reason: 'Each sea zone on the route must touch the one before it' };
        at = next;
      }
      return { ok: true };
    }
    case 'wing.mission': {
      const wing = state.wings[command.wing];
      if (!wing || wing.owner !== command.country) return { ok: false, reason: 'No such air wing' };
      if (!land?.air) return { ok: false, reason: 'The map is not loaded' };
      if (command.mission === 'rest') return command.target === '' ? { ok: true } : { ok: false, reason: 'A resting wing has no target' };
      const rule = land.air.planes[wing.type];
      if (!rule || !rule.missions.includes(command.mission)) return { ok: false, reason: 'This kind of aircraft cannot fly that mission' };
      if (land.stateIndex[command.target] === undefined) return { ok: false, reason: 'No such state' };
      if (!withinKm(land, wing.base, command.target, rule.rangeKm)) return { ok: false, reason: 'That is out of range of the wing\'s airfield' };
      return { ok: true };
    }
    case 'wing.rebase': {
      const wing = state.wings[command.wing];
      if (!wing || wing.owner !== command.country) return { ok: false, reason: 'No such air wing' };
      if (!land?.air) return { ok: false, reason: 'The map is not loaded' };
      if (wing.base === command.base) return { ok: false, reason: 'The wing is already there' };
      if (state.airfields[command.base] === undefined || state.states[command.base]?.owner !== command.country) return { ok: false, reason: 'Your country holds no airfield there' };
      if (airfieldLoad(state, command.base) + wing.size > airfieldCapacity(state, land.air, command.base)) return { ok: false, reason: 'That airfield is full' };
      return { ok: true };
    }
    case 'cheat.equipment':
      if (!rules.equipment[command.equipment]) return { ok: false, reason: 'Unknown equipment' };
      return cheatAmount(command.amount);
    case 'cheat.resource':
      if (!rules.resources[command.resource]) return { ok: false, reason: 'Unknown resource' };
      return cheatAmount(command.amount);
    case 'cheat.mandate':
    case 'cheat.convoys':
      return cheatAmount(command.amount);
    case 'cheat.giveState': {
      const target = state.states[command.state];
      if (!target) return { ok: false, reason: `Unknown state ${command.state}` };
      if (target.owner === command.country) return { ok: false, reason: 'That state already belongs to this country' };
      return { ok: true };
    }
    case 'cheat.build': {
      const target = state.states[command.state];
      if (!target) return { ok: false, reason: `Unknown state ${command.state}` };
      if (target.owner !== command.country) return { ok: false, reason: 'That state belongs to another country' };
      if (command.building !== 'workshop' && command.building !== 'arsenal') return { ok: false, reason: 'Only Workshops and Arsenals can be added' };
      if (!Number.isInteger(command.amount) || command.amount === 0 || Math.abs(command.amount) > 1000) return { ok: false, reason: 'Amount must be a whole number from -1000 to 1000, not 0' };
      return { ok: true };
    }
    case 'cheat.spawn': {
      if (!land) return { ok: false, reason: 'The map is not loaded' };
      if (!land.rules.formations[command.formation]) return { ok: false, reason: 'Unknown formation' };
      if (!Number.isInteger(command.province) || !land.state[command.province]) return { ok: false, reason: 'No such land province' };
      if (unitCount(state, command.country) >= land.rules.maxUnitsPerCountry) return { ok: false, reason: 'That country has the most formations allowed' };
      return { ok: true };
    }
  }
}

function cheatAmount(amount: number): CommandResult {
  if (!Number.isInteger(amount) || amount === 0 || Math.abs(amount) > CHEAT_MAX_AMOUNT) {
    return { ok: false, reason: 'Amount must be a whole number, not 0, at most a billion either way' };
  }
  return { ok: true };
}

/** Applies a command. Invalid commands are ignored, identically on every machine. */
export function applyCommand(state: GameState, command: Command, rules: EconomyRules, land?: LandData): CommandResult {
  const result = validateCommand(state, command, rules, land);
  if (!result.ok) return result;
  const country = state.countries[command.country]!;
  switch (command.type) {
    case 'country.spendMandate':
      country.mandateMilli -= command.amountMilli;
      break;
    case 'country.rename':
      country.name = command.name;
      break;
    case 'construction.add':
      country.construction.push({ state: command.state, building: command.building, progressMilli: 0 });
      break;
    case 'construction.cancel':
      country.construction.splice(command.index, 1);
      break;
    case 'construction.move': {
      const [project] = country.construction.splice(command.from, 1);
      country.construction.splice(command.to, 0, project!);
      break;
    }
    case 'production.addLine':
      country.production.push({ equipment: command.equipment, arsenals: 0, efficiencyMilli: rules.lineEfficiencyStartMilli, progressMilli: 0 });
      break;
    case 'production.setArsenals': {
      const line = country.production[command.index]!;
      line.efficiencyMilli = blendedEfficiency(rules, line, command.arsenals);
      line.arsenals = command.arsenals;
      break;
    }
    case 'production.removeLine':
      country.production.splice(command.index, 1);
      break;
    case 'unit.move': {
      const unit = state.units[command.unit]!;
      // A new first step starts from scratch; carrying on towards the same province keeps the ground covered.
      if (unit.path[0] !== command.path[0]) unit.progressMilli = 0;
      unit.path = [...command.path];
      setMarching(state, unit.id, true);
      break;
    }
    case 'unit.stop': {
      const unit = state.units[command.unit]!;
      unit.path = [];
      unit.progressMilli = 0;
      setMarching(state, unit.id, false);
      break;
    }
    case 'diplomacy.declareWar':
      state.wars.push(warKey(command.country, command.target));
      state.wars.sort();
      break;
    case 'diplomacy.makePeace': {
      const key = warKey(command.country, command.target);
      state.wars = state.wars.filter((w) => w !== key);
      // Occupied provinces stay with whoever holds them.
      break;
    }
    case 'fleet.rebase': {
      const fleet = state.fleets[command.fleet]!;
      fleet.sea = fleetSea(land!, fleet);
      fleet.path = findSeaPath(land!, fleet.sea, land!.seaOf[command.base]!) ?? [];
      fleet.progressMilli = 0;
      fleet.dockAt = command.base;
      if (fleet.path.length === 0) enterPort(state, land!, fleet);
      break;
    }
    case 'fleet.sail': {
      const fleet = state.fleets[command.fleet]!;
      // Leaving port puts the fleet in the waters off its base.
      fleet.sea = fleetSea(land!, fleet);
      fleet.path = [...command.path];
      fleet.progressMilli = 0;
      fleet.dockAt = 0;
      break;
    }
    case 'wing.mission': {
      const wing = state.wings[command.wing]!;
      wing.mission = command.mission;
      wing.target = command.target;
      break;
    }
    case 'wing.rebase': {
      // The wing lands at its new field and rests until it is given a mission from there.
      const wing = state.wings[command.wing]!;
      wing.base = command.base;
      wing.mission = 'rest';
      wing.target = '';
      break;
    }
    case 'cheat.equipment':
      country.stockpile[command.equipment] = Math.max(0, (country.stockpile[command.equipment] ?? 0) + command.amount);
      break;
    case 'cheat.resource':
      country.resourceStock[command.resource] = Math.max(0, (country.resourceStock[command.resource] ?? 0) + command.amount);
      break;
    case 'cheat.mandate':
      country.mandateMilli = Math.max(0, country.mandateMilli + command.amount * MILLI);
      break;
    case 'cheat.convoys':
      country.convoys = Math.max(0, country.convoys + command.amount);
      break;
    case 'cheat.giveState': {
      state.states[command.state]!.owner = command.country;
      if (land) {
        for (const p of land.provincesOfState[command.state] ?? []) {
          if (state.control[p] === command.country) delete state.control[p];
        }
      }
      break;
    }
    case 'cheat.build': {
      const target = state.states[command.state]!;
      const key = command.building === 'workshop' ? 'workshops' : 'arsenals';
      const added = Math.max(-target[key], command.amount);
      target[key] += added;
      if (target.workshops + target.arsenals > target.slots) target.slots = target.workshops + target.arsenals;
      break;
    }
    case 'cheat.spawn':
      addUnit(state, command.country, command.formation, command.province);
      break;
  }
  return { ok: true };
}

/** Stable ordering for commands due in the same hour. */
export function compareScheduled(a: ScheduledCommand, b: ScheduledCommand): number {
  return a.hour - b.hour || a.seq - b.seq;
}
