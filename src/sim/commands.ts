import { BUILDINGS, arsenalTotals, blendedEfficiency, freeSlots, queuedCount, type Building, type EconomyRules, type EquipmentId } from './economy';
import type { CountryId, GameState, StateId } from './state';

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
  | { type: 'production.removeLine'; country: CountryId; index: number };

/** A command with the game hour it takes effect and a sequence number that fixes its order. */
export interface ScheduledCommand {
  hour: number;
  seq: number;
  command: Command;
}

export type CommandResult = { ok: true } | { ok: false; reason: string };

/** Checks a command against the current state without changing anything. */
export function validateCommand(state: GameState, command: Command, rules: EconomyRules): CommandResult {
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
  }
}

/** Applies a command. Invalid commands are ignored, identically on every machine. */
export function applyCommand(state: GameState, command: Command, rules: EconomyRules): CommandResult {
  const result = validateCommand(state, command, rules);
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
  }
  return { ok: true };
}

/** Stable ordering for commands due in the same hour. */
export function compareScheduled(a: ScheduledCommand, b: ScheduledCommand): number {
  return a.hour - b.hour || a.seq - b.seq;
}
