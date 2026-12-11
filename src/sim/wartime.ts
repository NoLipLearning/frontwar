import { HOURS_PER_DAY, dayFromText } from './calendar';
import { atWar, controllerOf, setMarching, unitCount, type LandData } from './land';
import { releaseUnits, type ArmyId } from './operations';
import { areAllied, guarantees, hasPact, logEvent, type VolunteerPlan } from './politics';
import { MILLI, sortedIds, type CountryId, type GameState } from './state';
import type { Modifiers } from './agenda';

/**
 * The high command and wartime diplomacy.
 *
 * - Command power: every country builds it up a little each day. It is spent to make a general
 *   a field marshal (a bigger army, fighting better), to teach a general a trait, and on
 *   army orders: a short push in attack or defence.
 * - Volunteers: a country at peace sends a few formations to fight for a country at war. They
 *   fight under its flag and come home when its wars end.
 * - Military access: leave to march over another country's ground. Allies always have it.
 * - Governments in exile: when a country with allies still fighting gives up, part of its army
 *   and its fleet escape to the leader of its faction and fight on, and go home when it is freed.
 * - Difficulty: a handicap or a head start for one country, chosen as the game begins.
 *
 * Rules: data/rules/land.json (`command`, `wartime`) and data/rules/difficulty.json.
 */

export interface ArmyOrderRule {
  costMilli: number;
  days: number;
  attackMilli?: number;
  defenceMilli?: number;
}

export interface CommandRules {
  /** Command power gained a day and the most a country can hold, in thousandths. */
  dailyMilli: number;
  maxMilli: number;
  promoteCostMilli: number;
  /** What a field marshal adds to the army's attack and defence, and how many times more formations the army holds. */
  marshalAttackMilli: number;
  marshalDefenceMilli: number;
  marshalUnitsFactor: number;
  /** Cost of teaching a general a trait he has not earned in battle. */
  traitCostMilli: number;
  maxTraits: number;
  orders: Record<string, ArmyOrderRule>;
}

export interface WartimeRules {
  volunteers: { maxFormations: number; ownPerVolunteer: number; /** A country needs at least this many formations of its own to send any (absent = no minimum). */ minFormations?: number };
  /** Share of a fallen country's formations that escape into exile, in thousandths. */
  exileShareMilli: number;
}

export interface DifficultyRules {
  levels: Record<string, Modifiers>;
}

export type WartimeCommand =
  /** Make an army's general a field marshal, for command power. */
  | { type: 'army.promote'; country: CountryId; army: ArmyId }
  /** Give an army a short order (see the command rules), for command power. */
  | { type: 'army.order'; country: CountryId; army: ArmyId; order: string }
  /** Teach an army's general a trait, for command power. */
  | { type: 'army.trait'; country: CountryId; army: ArmyId; trait: string }
  /** Send formations to fight for a country at war. */
  | { type: 'volunteers.send'; country: CountryId; target: CountryId; units: string[] }
  /** Call the volunteers home from a country. */
  | { type: 'volunteers.recall'; country: CountryId; target: CountryId }
  /** Ask another country for leave to march over its ground. It answers at once. */
  | { type: 'access.ask'; country: CountryId; target: CountryId }
  /** Give another country leave to march over this one's ground, or take it away. */
  | { type: 'access.grant'; country: CountryId; target: CountryId; on: boolean }
  /** Set how hard or easy the game is for one country. Only before the clock first moves. */
  | { type: 'game.setDifficulty'; country: CountryId; level: string };

const TYPES = new Set(['army.promote', 'army.order', 'army.trait', 'volunteers.send', 'volunteers.recall', 'access.ask', 'access.grant', 'game.setDifficulty']);
export function isWartimeCommand(command: { type: string }): command is WartimeCommand {
  return TYPES.has(command.type);
}

type Result = { ok: true } | { ok: false; reason: string };
const ok: Result = { ok: true };
const no = (reason: string): Result => ({ ok: false, reason });

const alive = (state: GameState, land: LandData, country: CountryId) => {
  const capital = state.countries[country]?.capital ?? 0;
  return capital > 0 && state.states[land.state[capital] ?? '']?.owner === country;
};

/** Command power a country holds, in thousandths. */
export const commandPower = (state: GameState, country: CountryId) => state.countries[country]?.commandMilli ?? 0;

/** How many formations an army may hold: twice as many under a field marshal. */
export function armyCapacity(land: LandData, army: { general: { fieldMarshal?: boolean } } | undefined): number {
  const ops = land.rules.operations;
  if (!ops) return 0;
  return ops.maxUnitsPerArmy * (army?.general.fieldMarshal ? (ops.command?.marshalUnitsFactor ?? 1) : 1);
}

/** Formations of `country` now fighting for others, and how many it may send in all. */
export function volunteerLimits(state: GameState, land: LandData, country: CountryId): { abroad: number; limit: number } {
  const rules = land.rules.wartime?.volunteers;
  let abroad = 0;
  for (const id in state.units) if (state.units[id]!.volunteerOf === country) abroad++;
  if (!rules) return { abroad, limit: 0 };
  // A small army cannot spare men: below the minimum nothing may be sent.
  if (rules.minFormations && unitCount(state, country) + abroad < rules.minFormations) return { abroad, limit: 0 };
  return { abroad, limit: Math.min(rules.maxFormations, Math.floor((unitCount(state, country) + abroad) / rules.ownPerVolunteer)) };
}

/** Whether `target` would let `country` march over its ground, and why not. */
export function wouldGrantAccess(state: GameState, country: CountryId, target: CountryId): Result {
  if (atWar(state, country, target)) return no('You are at war with that country');
  if (areAllied(state, country, target) || hasPact(state, country, target)) return ok;
  if (guarantees(state, country, target) || guarantees(state, target, country)) return ok;
  for (const war of state.wars) {
    const [a, b] = war.split('|') as [string, string];
    // Nobody lets the enemy of a friend through.
    if ((a === country && areAllied(state, b, target)) || (b === country && areAllied(state, a, target))) return no('You are at war with its allies');
  }
  const mine = state.politics[country]?.ideology, theirs = state.politics[target]?.ideology;
  if (mine !== undefined && mine === theirs) return ok;
  return no('It does not trust your government: only friends, guarantors and like-minded governments are let through');
}

export function hasAccess(state: GameState, country: CountryId, host: CountryId): boolean {
  return state.diplomacy.access?.[`${country}>${host}`] === 1;
}

/** Works out afresh who may march where: leave given, and allies. */
export function refreshAccess(state: GameState): void {
  const d = state.diplomacy;
  const access: Record<string, 1> = {};
  for (const g of d.accessGrants ?? []) access[g] = 1;
  for (const id of sortedIds(d.factions)) {
    const members = d.factions[id]!.members;
    for (const a of members) for (const b of members) if (a !== b) access[`${a}>${b}`] = 1;
  }
  for (const id in state.countries) {
    const lord = state.countries[id]!.overlord;
    if (lord && state.countries[lord]) { access[`${id}>${lord}`] = 1; access[`${lord}>${id}`] = 1; }
  }
  if (Object.keys(access).length > 0) d.access = access;
  else delete d.access;
}

export function validateWartimeCommand(state: GameState, command: WartimeCommand, land: LandData | undefined, difficulty?: DifficultyRules): Result {
  if (command.type === 'game.setDifficulty') {
    if (!difficulty?.levels[command.level]) return no('Unknown difficulty');
    if (state.hour !== (state.startHour ?? 0)) return no('Difficulty is chosen before the game begins');
    return ok;
  }
  if (!land) return no('The map is not loaded');
  const cmd = land.rules.operations?.command;
  switch (command.type) {
    case 'army.promote':
    case 'army.order':
    case 'army.trait': {
      if (!cmd) return no('There is no high command in this game');
      const army = state.armies[command.army];
      if (!army || army.owner !== command.country) return no('No such army');
      const have = commandPower(state, command.country);
      if (command.type === 'army.promote') {
        if (army.general.fieldMarshal) return no('Already a field marshal');
        return have >= cmd.promoteCostMilli ? ok : no('Not enough command power');
      }
      if (command.type === 'army.order') {
        const order = cmd.orders[command.order];
        if (!order) return no('Unknown order');
        if (army.order) return no('The army is already carrying out an order');
        return have >= order.costMilli ? ok : no('Not enough command power');
      }
      const trait = land.rules.operations?.traits?.[command.trait];
      if (!trait) return no('Unknown trait');
      if (army.general.traits?.includes(command.trait)) return no('The general already has that trait');
      if ((army.general.traits?.length ?? 0) >= cmd.maxTraits) return no(`A general has at most ${cmd.maxTraits} traits`);
      return have >= cmd.traitCostMilli ? ok : no('Not enough command power');
    }
    case 'volunteers.send': {
      if (!land.rules.wartime) return no('Volunteers are not in this game');
      if (!state.countries[command.target] || command.target === command.country) return no('No such country');
      if (!Array.isArray(command.units) || command.units.length === 0) return no('No formations chosen');
      if (new Set(command.units).size !== command.units.length) return no('A formation is listed twice');
      for (const id of command.units) {
        const unit = state.units[id];
        if (unit?.owner !== command.country || unit.volunteerOf || unit.exileOf) return no('No such formation');
      }
      if (state.wars.some((w) => w.split('|').includes(command.country))) return no('A country at war keeps its formations at home');
      if (!state.wars.some((w) => w.split('|').includes(command.target))) return no('That country is not at war');
      if (!alive(state, land, command.target)) return no('That country has lost its capital');
      const { abroad, limit } = volunteerLimits(state, land, command.country);
      const minFormations = land.rules.wartime.volunteers.minFormations ?? 0;
      if (minFormations && unitCount(state, command.country) + abroad < minFormations) return no(`A country needs ${minFormations} formations of its own before it can send volunteers`);
      if (abroad + command.units.length > limit) return no(`You can send ${Math.max(0, limit - abroad)} more formations`);
      if (unitCount(state, command.target) + command.units.length > land.rules.maxUnitsPerCountry) return no('That country cannot take more formations');
      return ok;
    }
    case 'volunteers.recall': {
      for (const id in state.units) if (state.units[id]!.volunteerOf === command.country && state.units[id]!.owner === command.target) return ok;
      return no('You have no volunteers there');
    }
    case 'access.ask': {
      if (!state.countries[command.target] || command.target === command.country) return no('No such country');
      if (hasAccess(state, command.country, command.target)) return no('You already have leave to cross');
      return wouldGrantAccess(state, command.country, command.target);
    }
    case 'access.grant': {
      if (!state.countries[command.target] || command.target === command.country) return no('No such country');
      if (command.on && atWar(state, command.country, command.target)) return no('You are at war with that country');
      const key = `${command.target}>${command.country}`;
      if (command.on === (state.diplomacy.accessGrants?.includes(key) ?? false)) return no(command.on ? 'Already given' : 'Never given');
      return ok;
    }
  }
}

/** Sends a formation to stand at a country's capital. */
function sendTo(state: GameState, id: string, province: number): void {
  const unit = state.units[id]!;
  setMarching(state, id, false);
  unit.province = province;
  unit.path = [];
  unit.progressMilli = 0;
}

function comeHome(state: GameState, land: LandData, id: string, home: CountryId): void {
  const unit = state.units[id]!;
  releaseUnits(state, [id]);
  if (state.landings) state.landings = state.landings.filter((l) => l.unit !== id);
  unit.owner = home;
  delete unit.volunteerOf;
  delete unit.exileOf;
  sendTo(state, id, state.countries[home]!.capital);
  void land;
}

export function applyWartimeCommand(state: GameState, command: WartimeCommand, land: LandData | undefined, difficulty?: DifficultyRules): void {
  const country = state.countries[command.country]!;
  const cmd = land?.rules.operations?.command;
  const day = Math.floor(state.hour / HOURS_PER_DAY);
  switch (command.type) {
    case 'game.setDifficulty': {
      const mods = difficulty!.levels[command.level]!;
      const all = (state.handicaps ??= {});
      if (Object.keys(mods).length === 0) delete all[command.country];
      else all[command.country] = { level: command.level, modifiers: { ...mods } };
      if (Object.keys(all).length === 0) delete state.handicaps;
      break;
    }
    case 'army.promote':
      country.commandMilli = commandPower(state, command.country) - cmd!.promoteCostMilli;
      state.armies[command.army]!.general.fieldMarshal = true;
      break;
    case 'army.order': {
      const order = cmd!.orders[command.order]!;
      country.commandMilli = commandPower(state, command.country) - order.costMilli;
      const army = state.armies[command.army]!;
      army.order = command.order;
      army.orderUntilDay = day + order.days;
      break;
    }
    case 'army.trait': {
      country.commandMilli = commandPower(state, command.country) - cmd!.traitCostMilli;
      const general = state.armies[command.army]!.general;
      general.traits = [...(general.traits ?? []), command.trait].sort();
      break;
    }
    case 'volunteers.send': {
      releaseUnits(state, command.units);
      const capital = state.countries[command.target]!.capital;
      for (const id of [...command.units].sort()) {
        const unit = state.units[id]!;
        if (state.landings) state.landings = state.landings.filter((l) => l.unit !== id);
        unit.owner = command.target;
        unit.volunteerOf = command.country;
        sendTo(state, id, capital);
      }
      logEvent(state, 'volunteers', command.country, command.target, String(command.units.length));
      break;
    }
    case 'volunteers.recall':
      for (const id of sortedIds(state.units)) {
        const unit = state.units[id]!;
        if (unit.volunteerOf === command.country && unit.owner === command.target) comeHome(state, land!, id, command.country);
      }
      break;
    case 'access.ask':
    case 'access.grant': {
      const key = command.type === 'access.ask' ? `${command.country}>${command.target}` : `${command.target}>${command.country}`;
      const grants = new Set(state.diplomacy.accessGrants ?? []);
      if (command.type === 'access.ask' || command.on) grants.add(key);
      else grants.delete(key);
      if (grants.size > 0) state.diplomacy.accessGrants = [...grants].sort();
      else delete state.diplomacy.accessGrants;
      refreshAccess(state);
      logEvent(state, 'access', key.split('>')[0]!, key.split('>')[1]!, grants.has(key) ? 'on' : 'off');
      break;
    }
  }
}

/**
 * A country gives up with friends still fighting: part of its army escapes to the leader of
 * its faction and fights on under it. Called by `capitulate` before the rest lay down their arms.
 */
export function goIntoExile(state: GameState, land: LandData, loser: CountryId): void {
  const rules = land.rules.wartime;
  if (!rules || rules.exileShareMilli <= 0 || loser.endsWith('_R')) return;
  let host = '';
  for (const id of sortedIds(state.diplomacy.factions)) {
    const f = state.diplomacy.factions[id]!;
    if (f.members.includes(loser) && f.leader !== loser) host = f.leader;
  }
  if (!host || !alive(state, land, host) || !state.wars.some((w) => w.split('|').includes(host))) return;
  const capital = state.countries[host]!.capital;
  let room = land.rules.maxUnitsPerCountry - unitCount(state, host);
  let turn = 0, escaped = 0;
  for (const id of sortedIds(state.units)) {
    const unit = state.units[id]!;
    if (unit.owner !== loser || unit.volunteerOf) continue;
    // Spread the escape evenly over the army, by a running count.
    turn += rules.exileShareMilli;
    if (turn < MILLI || room <= 0) continue;
    turn -= MILLI;
    room--;
    escaped++;
    releaseUnits(state, [id]);
    if (state.landings) state.landings = state.landings.filter((l) => l.unit !== id);
    unit.owner = host;
    unit.exileOf = loser;
    sendTo(state, id, capital);
  }
  if (escaped === 0) return;
  (state.diplomacy.exiles ??= {})[loser] = host;
  logEvent(state, 'exile', loser, host, String(escaped));
}

/** The daily round: command power, orders running out, and (weekly) volunteers and exiles going home. */
export function dailyWartime(state: GameState, land: LandData, ids: string[] = sortedIds(state.countries)): void {
  const day = Math.floor(state.hour / HOURS_PER_DAY);
  const cmd = land.rules.operations?.command;
  if (cmd) {
    for (const id of ids) {
      const c = state.countries[id]!;
      const have = c.commandMilli ?? 0;
      if (have < cmd.maxMilli) c.commandMilli = Math.min(cmd.maxMilli, have + cmd.dailyMilli);
    }
    for (const id in state.armies) {
      const army = state.armies[id]!;
      if (army.order && day >= (army.orderUntilDay ?? 0)) { delete army.order; delete army.orderUntilDay; }
    }
  }
  if (day % 7 !== 3) return;
  refreshAccess(state);
  const fighting = new Set<CountryId>();
  for (const war of state.wars) for (const side of war.split('|')) fighting.add(side);
  const exiles = state.diplomacy.exiles;
  for (const id of sortedIds(state.units)) {
    const unit = state.units[id]!;
    if (unit.volunteerOf) {
      const home = unit.volunteerOf;
      if (!alive(state, land, home)) { delete unit.volunteerOf; continue; }
      if (!fighting.has(unit.owner) || atWar(state, home, unit.owner)) comeHome(state, land, id, home);
      continue;
    }
    if (unit.exileOf) {
      if (alive(state, land, unit.exileOf)) comeHome(state, land, id, unit.exileOf);
      continue;
    }
    // A formation left on ground it has no leave to stand on goes home.
    const holder = controllerOf(state, land, unit.province);
    if (holder !== undefined && holder !== unit.owner && !atWar(state, unit.owner, holder) && !hasAccess(state, unit.owner, holder) && alive(state, land, unit.owner)) {
      sendTo(state, id, state.countries[unit.owner]!.capital);
    }
  }
  if (exiles) {
    for (const loser of Object.keys(exiles).sort()) if (alive(state, land, loser)) delete exiles[loser];
    if (Object.keys(exiles).length === 0) delete state.diplomacy.exiles;
  }
}

/**
 * The computer's volunteers, from the historical plans: once a month a country at peace tops up
 * the formations it has fighting for each target at war, within the volunteer limit. Newest
 * formations go first, so the army at home keeps its old order.
 */
export function planVolunteerOrders(state: GameState, land: LandData, plans: readonly VolunteerPlan[], country: CountryId): WartimeCommand[] {
  const out: WartimeCommand[] = [];
  if (!land.rules.wartime) return out;
  const day = Math.floor(state.hour / HOURS_PER_DAY);
  let { abroad, limit } = volunteerLimits(state, land, country);
  for (const plan of plans) {
    if (plan.country !== country || day < dayFromText(plan.from) || (plan.until && day > dayFromText(plan.until))) continue;
    let there = 0;
    for (const id in state.units) if (state.units[id]!.volunteerOf === country && state.units[id]!.owner === plan.target) there++;
    const want = Math.min(plan.formations - there, limit - abroad);
    if (want <= 0) continue;
    const mine = sortedIds(state.units).filter((id) => state.units[id]!.owner === country && !state.units[id]!.volunteerOf && !state.units[id]!.exileOf).reverse().slice(0, want);
    if (mine.length === 0) continue;
    const command: WartimeCommand = { type: 'volunteers.send', country, target: plan.target, units: mine };
    if (!validateWartimeCommand(state, command, land).ok) continue;
    out.push(command);
    abroad += mine.length;
  }
  return out;
}
