import { BUILDINGS, arsenalTotals, blendedEfficiency, convertible, freeSlots, navalBaseSite, queuedAt, siteLevel, switchedEfficiency, type Building, type EconomyRules, type EquipmentId, type ResourceId } from './economy';
import { planWay, startShipment } from './shipping';
import { friendsOf, addUnit, atWar, canEnter, railStepsOf, setMarching, unitCount, stepCost, warKey, type LandData, type UnitId } from './land';
import { airfieldCapacity, airfieldLoad, atomicStrike, checkAtomicStrike, checkMissileLaunch, checkWingForm, deployDaysLeft, formWing, launchMissiles, rebaseHours, withinKm, type Mission, type PlaneId, type WingId } from './air';
import { baseHolder, checkRefit, enterPort, findSeaPath, fleetSea, refitCost, type FleetId } from './navy';
import { applyFleetOrder, checkFleetOrder, endMission, type NavalMission } from './missions';
import { conferenceFor, occupationLawOf, warPairs, whitePeace, type Demand } from './peace';
import { applyFormationCommand, formationRule, validateFormationCommand, type FormationCommand } from './formations';
import { MILLI, type CountryId, type GameState, type StateId } from './state';
import { researchSlots, startResearch, stopResearch, techIndex, techStatus } from './research';
import { dropGoal, pickGoal, validateDrop, validatePick } from './agenda';
import { AGGRESSIONS, ARROW_STYLES, addUnitsToArmy, armyId, newArmy, nextGeneral, releaseUnits, type Aggression, type ArmyId, type ArrowStyle, unlinkPincer } from './operations';
import type { ProvinceId, SeaId } from './world';
import { applyPoliticsCommand, canDeclareWar, declareWar, startWar, underTruce, isPoliticsCommand, validatePoliticsCommand, type PoliticsCommand } from './politics';
import { answerPending, decisionCheck, eventRuleOf, takeDecision } from './events';
import { checkDeal, REFIT, shipyardCount } from './trade';
import { addEmbargo, canProduce, checkLicence, hasEmbargo, licenceFor, licencePriceMilli, liftEmbargo } from './traderelations';
import { cancelLanding, checkLanding, checkSail, orderLanding, orderSail, portsTowards } from './landings';
import { boostDoctrine, checkDoctrineBoost } from './experience';
import { applyStrategyCommand, isStrategyCommand, validateStrategyCommand, type StrategyCommand } from './strategy';
import { applyTreatyCommand, isTreatyCommand, validateTreatyCommand, type TreatyCommand } from './treaties';
import { applyResistanceCommand, isResistanceCommand, validateResistanceCommand, type ResistanceCommand } from './resistance';
import { applyOptionsCommand, applyPlayersCommand, isOptionsCommand, isPlayersCommand, validateOptionsCommand, type OptionsCommand, type PlayersCommand } from './options';
import { applyRelationsCommand, isRelationsCommand, validateRelationsCommand, type RelationsCommand } from './relations';
import { applyGeneralCommand, isGeneralCommand, recallGeneral, validateGeneralCommand, type GeneralCommand } from './generals';
import { applyWartimeCommand, armyCapacity, isWartimeCommand, validateWartimeCommand, type WartimeCommand } from './wartime';

/**
 * Commands are the only way anything outside the simulation can change the game
 * (architecture rule 3). A command is plain data, so it can be saved, replayed,
 * and sent over the network for multiplayer.
 */
export type Command =
  | { type: 'country.spendMandate'; country: CountryId; amountMilli: number; reason: string }
  | { type: 'country.rename'; country: CountryId; name: string }
  | { type: 'construction.add'; country: CountryId; state: StateId; building: Building; /** Change a factory of the state over in place instead of building a new one. */ convert?: true }
  | { type: 'construction.cancel'; country: CountryId; index: number }
  | { type: 'construction.move'; country: CountryId; from: number; to: number }
  /** A new line at the end of the list, with `arsenals` of the idle Arsenals on it (fewer when fewer are idle; absent: none). */
  | { type: 'production.addLine'; country: CountryId; equipment: EquipmentId; arsenals?: number }
  | { type: 'production.setArsenals'; country: CountryId; index: number; arsenals: number }
  | { type: 'production.removeLine'; country: CountryId; index: number }
  /** Moves a production line to another place in the list: earlier lines are served first. */
  | { type: 'production.move'; country: CountryId; from: number; to: number }
  /** The line's Arsenals turn to other equipment, keeping part of their efficiency (EconomyRules.lineSwitch). */
  | { type: 'production.switchLine'; country: CountryId; index: number; equipment: EquipmentId }
  /** March along `path`: each province must touch the one before it. Use `findPath` to build it. */
  | { type: 'unit.move'; country: CountryId; unit: UnitId; path: ProvinceId[]; rail?: boolean }
  | { type: 'unit.stop'; country: CountryId; unit: UnitId }
  /**
   * Declare war. With politics loaded it needs a war goal (see `diplomacy.justify`) and calls in
   * factions, pacts and guarantors on both sides; without politics it opens a plain war at once.
   */
  | { type: 'diplomacy.declareWar'; country: CountryId; target: CountryId }
  /** A peace with no terms: the war stops and occupied ground goes back to its owners. Puppets follow their overlords. */
  | { type: 'diplomacy.makePeace'; country: CountryId; target: CountryId }
  /** `equipment` may name a raw material (`amount` is then tonnes from the resource store). */
  | { type: 'diplomacy.lendLease'; country: CountryId; target: CountryId; equipment: string; amount: number }
  /** Stops a lend-lease stream; what has not left yet stays at home. */
  | { type: 'diplomacy.stopLendLease'; country: CountryId; index: number }
  /** A winner's demands at the peace conference on a defeated country, in the order it wants them. Can be changed until the conference settles. */
  | { type: 'peace.submit'; country: CountryId; loser: CountryId; demands: Demand[] }
  /** Send a fleet to another naval base its country holds. It sails there by the shortest way and enters port. */
  | { type: 'fleet.rebase'; country: CountryId; fleet: FleetId; base: ProvinceId }
  /** Put to sea along `path`: each sea zone must touch the one before it. The fleet stays in the last one. An empty path halts it. */
  | { type: 'fleet.sail'; country: CountryId; fleet: FleetId; path: SeaId[] }
  /** Give a fleet a mission over up to a few sea zones (src/sim/missions.ts), or take it off its mission ('none', empty area). Sailing or rebasing by hand also ends the mission. */
  | { type: 'fleet.mission'; country: CountryId; fleet: FleetId; mission: NavalMission; area: SeaId[] }
  /** Put an admiral on record (by name) at the head of a fleet, taking him from another fleet if he leads one; '' relieves the fleet's admiral. */
  | { type: 'fleet.admiral'; country: CountryId; fleet: FleetId; name: string }
  /** Split ships off into a new fleet in the same place, with no mission and no admiral. */
  | { type: 'fleet.split'; country: CountryId; fleet: FleetId; ships: Record<string, number> }
  /** Sends a fleet lying at a big enough base to the shipyards to be brought up to the country's latest research. */
  | { type: 'fleet.refit'; country: CountryId; fleet: FleetId }
  /** Join a fleet into another in the same place (both in the same port, or both stopped in the same sea zone). */
  | { type: 'fleet.merge'; country: CountryId; fleet: FleetId; into: FleetId }
  /** Give an air wing a mission over a state within its range, or rest it (target ''). */
  | { type: 'wing.mission'; country: CountryId; wing: WingId; mission: Mission; target: StateId }
  /** Move an air wing to another airfield its country holds with room for it. A placeholder: it arrives at once. */
  | { type: 'wing.rebase'; country: CountryId; wing: WingId; base: StateId }
  /** Form a new wing from aircraft in store at one of the country's airfields. It takes days to deploy before it can fly. */
  | { type: 'wing.form'; country: CountryId; plane: PlaneId; base: StateId }
  /** Set the levels of the intelligence bureau and of counter-intelligence, each 0 to 5. */
  | { type: 'intel.budget'; country: CountryId; bureau: number; counter: number }
  /** Concentrate the bureau on one other country, or on none (''). */
  | { type: 'intel.focus'; country: CountryId; target: CountryId }
  /** Start breaking another country's codes, or stop (''). Work done on an earlier target is lost. */
  | { type: 'intel.decrypt'; country: CountryId; target: CountryId }
  /** Send a bomber wing to drop an atomic bomb from the country's stock on an enemy state within its range. */
  | { type: 'wing.atomicStrike'; country: CountryId; wing: WingId; target: StateId }
  /** Fire guided missiles from the country's store at the industry of an enemy state within range of its own ground. */
  | { type: 'missile.launch'; country: CountryId; target: StateId; count: number }
  /** Work on a technology in a research slot. With no slot it takes a free one; naming a busy slot replaces its project, which keeps the work done. */
  | { type: 'research.start'; country: CountryId; tech: string; slot?: number }
  /** Take a technology out of its slot. The work done is kept for later. */
  | { type: 'research.stop'; country: CountryId; tech: string }
  /** Laws, advisors, war goals, guarantees and factions: see src/sim/politics.ts. */
  | PoliticsCommand
  /** Pick an Agenda goal: it starts at once if nothing is under way, otherwise it joins the queue. */
  | { type: 'agenda.pick'; country: CountryId; goal: string }
  /** Drop the goal under way (index -1, its progress is lost) or a queued one. */
  | { type: 'agenda.drop'; country: CountryId; index: number }
  /** Raise a new army from formations, under the next general on record. They leave any army they were in. */
  | { type: 'army.create'; country: CountryId; units: UnitId[] }
  /** Put formations into an army. They leave any army they were in. */
  | { type: 'army.assign'; country: CountryId; army: ArmyId; units: UnitId[] }
  /** Take formations out of their armies. */
  | { type: 'army.release'; country: CountryId; units: UnitId[] }
  /** Stand an army down. Its formations stay where they are, under no army. */
  | { type: 'army.disband'; country: CountryId; army: ArmyId }
  /** Give an army a front: the border with `enemy` ('' for every country at war), within `sector` (states; empty for all of it). */
  | { type: 'army.front'; country: CountryId; army: ArmyId; enemy: CountryId; sector: StateId[] }
  /** Give an army a defensive line: provinces of its own country's ground to hold. */
  | { type: 'army.line'; country: CountryId; army: ArmyId; provinces: ProvinceId[] }
  /** Draw an offensive arrow from an army's front to a target province (0 removes it). */
  | { type: 'army.arrow'; country: CountryId; army: ArmyId; target: ProvinceId; style: ArrowStyle }
  /** Take away an army's plan. Its formations stay where they are. */
  /** Two armies drive at one province behind the enemy from two sides. */
  | { type: 'army.pincer'; country: CountryId; armies: [ArmyId, ArmyId]; target: ProvinceId }
  | { type: 'army.clearPlan'; country: CountryId; army: ArmyId }
  /** Start or halt an army's offensive. */
  | { type: 'army.execute'; country: CountryId; army: ArmyId; on: boolean }
  /** How much an army risks: how many attackers it wants per defender before going in. */
  | { type: 'army.aggression'; country: CountryId; army: ArmyId; aggression: Aggression }
  /** Give an army a fallback line behind its front, where worn formations rest (an empty list takes it away). */
  | { type: 'army.fallback'; country: CountryId; army: ArmyId; provinces: ProvinceId[] }
  /** Plan a landing from the sea for a whole army on an enemy coast (target 0 calls it off). */
  | { type: 'army.invade'; country: CountryId; army: ArmyId; target: ProvinceId }
  /** Spend experience on a doctrine being researched, to speed it up. */
  | { type: 'experience.doctrine'; country: CountryId; tech: string }
  /** Answer an event put to this country with one of its options. */
  | { type: 'event.answer'; country: CountryId; event: string; option: number }
  /** Take a decision, paying its Mandate. */
  | { type: 'decision.take'; country: CountryId; decision: string }
  /** Buy a raw material every day from another country, paying in Workshops. */
  | { type: 'trade.buy'; country: CountryId; resource: string; seller: CountryId; tonnesDaily: number }
  | { type: 'trade.cancel'; country: CountryId; index: number }
  /** Sell the target nothing and license it nothing (`on: true`), or lift that embargo. */
  | { type: 'trade.embargo'; country: CountryId; target: CountryId; on: boolean }
  /** Make an equipment under licence from a country that has researched it; `cancel` gives a licence up. */
  | { type: 'production.licence'; country: CountryId; from: CountryId; equipment: EquipmentId; cancel?: boolean }
  /** Order a ship (or 'convoy') from the country's shipyards. */
  | { type: 'shipyard.queue'; country: CountryId; kind: string }
  | { type: 'shipyard.cancel'; country: CountryId; index: number }
  /** Prepare a landing on an enemy province: from the sea (from a port) or by parachute (paratroopers at an airfield). */
  | { type: 'unit.land'; country: CountryId; unit: UnitId; target: ProvinceId; by: 'sea' | 'air' }
  /** Carry a formation by ship from the port it stands in to another port of its country's own. */
  | { type: 'unit.sail'; country: CountryId; unit: UnitId; to: ProvinceId }
  | { type: 'unit.cancelLanding'; country: CountryId; unit: UnitId }
  /** Formation designs, recruiting and linking formations to designs: see formations.ts. */
  | FormationCommand
  /** Field marshals, army orders, volunteers, military access and difficulty: see wartime.ts. */
  | WartimeCommand
  | GeneralCommand
  /** Game rules chosen at set-up (ironman, how the computer picks Agendas, the last year): see options.ts. */
  | OptionsCommand
  | PlayersCommand
  /** Non-aggression treaties: offer, answer, break. See treaties.ts. */
  | TreatyCommand
  | StrategyCommand
  /** Choose how occupied land is ruled (peace rules, `occupation.laws`). */
  | { type: 'occupation.setLaw'; country: CountryId; law: string }
  /** Collaboration governments: see resistance.ts. */
  | ResistanceCommand
  /** Opinion, faction leadership, demands, peace offers, subjects, expeditions and risings: see relations.ts. */
  | RelationsCommand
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

/**
 * Why a country may not build in a state, or '' when it may. Only on land that is fully its own: owned, not held
 * by an enemy (in whole or in part), and not land taken at a peace that is still unsettled.
 */
export function buildBlock(state: GameState, land: LandData | undefined, country: CountryId, id: StateId, onUnsettled = false): string {
  const target = state.states[id];
  if (!target) return `Unknown state ${id}`;
  if (target.owner !== country) return 'That state belongs to another country';
  const occ = state.occupation[id];
  if (occ?.annexed && !onUnsettled) return 'That land is not settled yet: it can be built on once it fully complies';
  if (occ && !occ.annexed) return 'That state is held by an enemy';
  if (land && (land.provincesOfState[id] ?? []).some((p) => state.control[p] !== undefined && state.control[p] !== country)) return 'An enemy holds part of that state';
  return '';
}

/** Checks a command against the current state without changing anything. */
export function validateCommand(state: GameState, command: Command, rules: EconomyRules, land?: LandData): CommandResult {
  const country = state.countries[command.country];
  if (!country) return { ok: false, reason: `Unknown country ${command.country}` };
  if (isPoliticsCommand(command)) return validatePoliticsCommand(state, rules.politics, command);
  if (isFormationCommand(command)) return validateFormationCommand(state, command, land);
  if (state.options?.ironman && isCheat(command)) return { ok: false, reason: 'Cheats are off in an ironman game' };
  if (isOptionsCommand(command)) return validateOptionsCommand(state, command);
  if (isPlayersCommand(command)) return { ok: true };
  if (isGeneralCommand(command)) return validateGeneralCommand(state, command, land);
  if (isWartimeCommand(command)) return validateWartimeCommand(state, command, land, rules.difficulty);
  if (isTreatyCommand(command)) return validateTreatyCommand(state, rules.politics, command);
  if (isStrategyCommand(command)) return validateStrategyCommand(state, command);
  if (isResistanceCommand(command)) return validateResistanceCommand(state, command, land);
  if (isRelationsCommand(command)) return validateRelationsCommand(state, rules.politics, command, land);
  if (command.type === 'occupation.setLaw') {
    if (!land?.peace?.occupation.laws?.[command.law]) return { ok: false, reason: 'Unknown occupation law' };
    if (occupationLawOf(land.peace, country) === command.law) return { ok: false, reason: 'That law is already in force' };
    return { ok: true };
  }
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
      const blocked = buildBlock(state, land, command.country, command.state, !command.convert && rules.buildings[command.building]?.onUnsettled);
      if (blocked) return { ok: false, reason: blocked };
      if (!BUILDINGS.includes(command.building)) return { ok: false, reason: 'Unknown building' };
      if (country.construction.length >= rules.maxQueueLength) return { ok: false, reason: 'The construction queue is full' };
      if (command.convert) {
        if (!rules.conversions?.[command.building]) return { ok: false, reason: 'Only Workshops and Arsenals can be converted' };
        if (convertible(state, rules, command.state, command.building) <= 0) return { ok: false, reason: 'No factory left to convert in that state' };
        return { ok: true };
      }
      const rule = rules.buildings[command.building];
      if (rule.usesSlot && freeSlots(state, command.state) <= 0) return { ok: false, reason: 'No free building slots in that state' };
      if ((command.building === 'shipyard' || command.building === 'coastalFort') && land && !(land.provincesOfState[command.state] ?? []).some((p) => land.seaOf[p]! > 0)) {
        return { ok: false, reason: command.building === 'shipyard' ? 'Shipyards need a coast' : 'Coastal forts need a coast' };
      }
      if (command.building === 'navalBase' && (!land || navalBaseSite(state, land, command.state) < 0)) return { ok: false, reason: 'Naval bases need a coast' };
      const province = command.building === 'navalBase' && land ? navalBaseSite(state, land, command.state) : undefined;
      if (rule.maxLevel > 0 && siteLevel(state, command.state, command.building, province) + queuedAt(state, command.state, command.building, province) >= rule.maxLevel) {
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
    case 'production.move':
      if (!Number.isInteger(command.from) || !Number.isInteger(command.to) || !country.production[command.from] || !country.production[command.to]) {
        return { ok: false, reason: 'No such production line' };
      }
      return { ok: true };
    case 'production.addLine':
      if (!rules.equipment[command.equipment]) return { ok: false, reason: 'Unknown equipment' };
      if (!canProduce(state, rules, command.country, command.equipment)) return { ok: false, reason: 'Research it first, or make it under licence' };
      if (country.production.length >= rules.maxProductionLines) return { ok: false, reason: 'No room for another production line' };
      if (command.arsenals !== undefined && (!Number.isInteger(command.arsenals) || command.arsenals < 0)) return { ok: false, reason: 'Arsenals must be a whole number, zero or more' };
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
    case 'production.switchLine': {
      const line = country.production[command.index];
      if (!Number.isInteger(command.index) || !line) return { ok: false, reason: 'No such production line' };
      if (!rules.lineSwitch) return { ok: false, reason: 'Lines cannot be switched' };
      const rule = rules.equipment[command.equipment];
      if (!rule) return { ok: false, reason: 'Unknown equipment' };
      if (!canProduce(state, rules, command.country, command.equipment)) return { ok: false, reason: 'Research it first, or make it under licence' };
      if (line.equipment === command.equipment) return { ok: false, reason: 'The line already makes that' };
      return { ok: true };
    }
    case 'unit.move': {
      const unit = state.units[command.unit];
      if (!unit || unit.owner !== command.country) return { ok: false, reason: 'No such formation' };
      if (!land) return { ok: false, reason: 'There is no map to march on' };
      if (!Array.isArray(command.path) || command.path.length === 0) return { ok: false, reason: 'No destination' };
      if (state.landings?.some((l) => l.unit === command.unit)) return { ok: false, reason: 'It is preparing a landing: call that off first' };
      if (command.path.length > land.rules.maxPathLength) return { ok: false, reason: 'That march is too long for one order' };
      if (command.rail !== undefined && typeof command.rail !== 'boolean') return { ok: false, reason: 'Bad order' };
      if (command.rail === true && railStepsOf(state, land, command.country, command.path) === 0) return { ok: false, reason: land.rules.redeploy ? 'Trains run only over your own or allied ground with railways, away from the enemy' : 'There are no trains' };
      let at = unit.province;
      for (const next of command.path) {
        if (!Number.isInteger(next) || !stepCost(land, formationRule(state, land, unit.formation), at, next)) return { ok: false, reason: 'The route is broken' };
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
      if (rules.politics && state.politics[command.country]) return canDeclareWar(state, rules.politics, command.country, command.target);
      if (!state.countries[command.target] || command.target === command.country) return { ok: false, reason: 'No such country to declare war on' };
      if (atWar(state, command.country, command.target)) return { ok: false, reason: 'Already at war' };
      if (underTruce(state, command.country, command.target)) return { ok: false, reason: 'A truce holds with that country' };
      if (country.overlord !== '') return { ok: false, reason: 'A puppet goes to war only with its overlord' };
      if (state.countries[command.target]!.overlord === command.country) return { ok: false, reason: 'That country is your puppet' };
      if (conferenceFor(state, command.target) || conferenceFor(state, command.country)) return { ok: false, reason: 'A peace conference is deciding that country\'s fate' };
      if (warPairs(state, command.country, command.target).length === 0) return { ok: false, reason: 'Already at war' };
      return { ok: true };
    case 'diplomacy.makePeace':
      if (!atWar(state, command.country, command.target)) return { ok: false, reason: 'Not at war with that country' };
      if (country.overlord !== '' || state.countries[command.target]!.overlord !== '') return { ok: false, reason: 'Peace is made by the overlords' };
      return { ok: true };
    case 'diplomacy.lendLease': {
      if (!rules.politics?.lendLease) return { ok: false, reason: 'Arms cannot be sent in this game' };
      if (!state.countries[command.target] || command.target === command.country) return { ok: false, reason: 'No such country to send arms to' };
      if (atWar(state, command.country, command.target)) return { ok: false, reason: 'You are at war with that country' };
      if (!state.wars.some((w) => w.split('|').includes(command.target))) return { ok: false, reason: 'That country is not at war' };
      if (!Number.isInteger(command.amount) || command.amount <= 0) return { ok: false, reason: 'Send a whole number of items' };
      // A raw material is sent from the resource store, equipment from the stockpile.
      const raw = !!rules.resources[command.equipment];
      if (((raw ? country.resourceStock : country.stockpile)[command.equipment] ?? 0) < command.amount) return { ok: false, reason: 'You do not have that much in store' };
      const stream = rules.politics.lendLease.stream;
      if (stream && land) {
        const list = country.lendLease ?? [];
        if (list.length >= stream.maxShipments && !list.some((s) => s.to === command.target && s.equipment === command.equipment && !!s.raw === raw)) return { ok: false, reason: 'Too many shipments under way' };
        if (planWay(state, land, command.country, command.target).link === 'none') return { ok: false, reason: 'There is no way to ship arms to them: no open way overland and no ports on both sides' };
      }
      return { ok: true };
    }
    case 'diplomacy.stopLendLease': {
      return Number.isInteger(command.index) && country.lendLease?.[command.index] ? { ok: true } : { ok: false, reason: 'No such shipment' };
    }
    case 'peace.submit': {
      const conference = conferenceFor(state, command.loser);
      if (!conference || !conference.seats.some((s) => s.country === command.country)) return { ok: false, reason: 'You have no seat at a peace conference on that country' };
      if (!Array.isArray(command.demands) || command.demands.length > 200) return { ok: false, reason: 'Too many demands' };
      for (const d of command.demands) {
        const ok = (d.kind === 'take' && typeof d.state === 'string') || d.kind === 'annex' || d.kind === 'puppet' || (d.kind === 'liberate' && typeof d.country === 'string');
        if (!ok) return { ok: false, reason: 'Unknown demand' };
      }
      return { ok: true };
    }
    case 'fleet.rebase': {
      const fleet = state.fleets[command.fleet];
      if (!fleet || fleet.owner !== command.country) return { ok: false, reason: 'No such fleet' };
      if (!land) return { ok: false, reason: 'The map is not loaded' };
      if (fleet.refitting) return { ok: false, reason: 'The fleet is in the yards for a refit' };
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
      if (fleet.refitting) return { ok: false, reason: 'The fleet is in the yards for a refit' };
      if (command.path.length > land.navy.maxSeaPathLength) return { ok: false, reason: 'That route is too long' };
      let at = fleetSea(land, fleet);
      if (at === 0) return { ok: false, reason: 'The fleet\'s base has no way out to sea' };
      for (const next of command.path) {
        if (!Number.isInteger(next) || !(land.seaNeighbours[at] ?? []).includes(next)) return { ok: false, reason: 'Each sea zone on the route must touch the one before it' };
        at = next;
      }
      return { ok: true };
    }
    case 'fleet.mission':
    case 'fleet.admiral':
    case 'fleet.split':
    case 'fleet.merge': {
      const reason = checkFleetOrder(state, land, command);
      return reason ? { ok: false, reason } : { ok: true };
    }
    case 'fleet.refit': {
      const fleet = state.fleets[command.fleet];
      if (!fleet || fleet.owner !== command.country) return { ok: false, reason: 'No such fleet' };
      if (!land?.navy || !rules.trade) return { ok: false, reason: 'The map is not loaded' };
      const why = checkRefit(state, land, fleet);
      if (why) return { ok: false, reason: why };
      if (shipyardCount(state, command.country) === 0) return { ok: false, reason: 'You have no shipyards' };
      if ((country.shipQueue?.length ?? 0) >= rules.trade.maxShipQueue) return { ok: false, reason: 'The ship queue is full' };
      return { ok: true };
    }
    case 'wing.mission': {
      const wing = state.wings[command.wing];
      if (!wing || wing.owner !== command.country) return { ok: false, reason: 'No such air wing' };
      if (!land?.air) return { ok: false, reason: 'The map is not loaded' };
      if (command.mission === 'rest') return command.target === '' ? { ok: true } : { ok: false, reason: 'A resting wing has no target' };
      if (deployDaysLeft(state, wing) > 0) return { ok: false, reason: `The wing is still deploying: ready in ${deployDaysLeft(state, wing)} days` };
      const rule = land.air.planes[wing.type];
      if (!rule || !rule.missions.includes(command.mission)) return { ok: false, reason: 'This kind of aircraft cannot fly that mission' };
      if (land.stateIndex[command.target] === undefined) return { ok: false, reason: 'No such state' };
      if (!withinKm(land, wing.base, command.target, rule.rangeKm)) return { ok: false, reason: 'That is out of range of the wing\'s airfield' };
      if (command.mission === 'interception') {
        const region = state.states[command.target];
        const holder = state.occupation[command.target]?.occupier ?? region?.owner ?? '';
        if (holder !== command.country && atWar(state, command.country, holder)) return { ok: false, reason: 'Interceptors defend your own or friendly ground' };
      }
      if (command.mission === 'portStrike' && !Object.keys(state.navalBases).some((p) => land.state[Number(p)] === command.target)) return { ok: false, reason: 'There is no naval base in that state' };
      if (command.mission === 'navalStrike' && !(land.stateSeas[command.target]?.length)) return { ok: false, reason: 'That state has no coast' };
      if (command.mission === 'airSupply' && !Object.keys(state.units).some((u) => state.units[u]!.owner === command.country && land.state[state.units[u]!.province] === command.target)) return { ok: false, reason: 'You have no formations in that state to supply' };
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
    case 'wing.form': {
      if (!land?.air) return { ok: false, reason: 'The map is not loaded' };
      const why = checkWingForm(state, land, command.country, command.plane, command.base);
      return why === '' ? { ok: true } : { ok: false, reason: why };
    }
    case 'intel.budget': {
      if (!land?.intel) return { ok: false, reason: 'The map is not loaded' };
      const max = land.intel.maxLevel;
      const fine = (n: number) => Number.isInteger(n) && n >= 0 && n <= max;
      if (!fine(command.bureau) || !fine(command.counter)) return { ok: false, reason: `Levels go from 0 to ${max}` };
      return { ok: true };
    }
    case 'intel.focus':
      if (command.target === '') return { ok: true };
      if (command.target === command.country || !state.countries[command.target]) return { ok: false, reason: 'Pick another country' };
      return { ok: true };
    case 'intel.decrypt':
      if (command.target === '') return { ok: true };
      if (command.target === command.country || !state.countries[command.target]) return { ok: false, reason: 'Pick another country' };
      if (country.intelBureau <= 0) return { ok: false, reason: 'Code-breaking needs an intelligence bureau' };
      if ((country.codesBroken[command.target] ?? 0) > 0) return { ok: false, reason: 'Their codes are already being read' };
      if (country.decryptTarget === command.target) return { ok: false, reason: 'The bureau is already working on them' };
      return { ok: true };
    case 'wing.atomicStrike': {
      if (!land) return { ok: false, reason: 'The map is not loaded' };
      const why = checkAtomicStrike(state, land, command.country, command.wing, command.target);
      return why === '' ? { ok: true } : { ok: false, reason: why };
    }
    case 'missile.launch': {
      if (!land) return { ok: false, reason: 'The map is not loaded' };
      const why = checkMissileLaunch(state, land, command.country, command.target, command.count);
      return why === '' ? { ok: true } : { ok: false, reason: why };
    }
    case 'research.start': {
      const research = rules.research;
      if (!research) return { ok: false, reason: 'There is no research in this game' };
      if (typeof command.tech !== 'string' || !techIndex(research).has(command.tech)) return { ok: false, reason: 'No such technology' };
      const status = techStatus(state, research, command.country, command.tech);
      if (status === 'done') return { ok: false, reason: 'Already researched' };
      if (status === 'active') return { ok: false, reason: 'Already being researched' };
      if (status === 'closed') return { ok: false, reason: 'Your country has taken another path in this group' };
      if (status === 'locked') return { ok: false, reason: 'Research what it builds on first' };
      const slots = researchSlots(state, research, command.country).total;
      const busy = country.research.active.length;
      if (command.slot === undefined) return busy < slots ? { ok: true } : { ok: false, reason: 'Every research slot is busy' };
      if (!Number.isInteger(command.slot) || command.slot < 0 || command.slot >= slots) return { ok: false, reason: 'No such research slot' };
      if (command.slot > busy) return { ok: false, reason: 'Fill the slots in order' };
      return { ok: true };
    }
    case 'research.stop':
      if (!country.research.active.some((p) => p.tech === command.tech)) return { ok: false, reason: 'That technology is not being researched' };
      return { ok: true };
    case 'agenda.pick':
      return validatePick(state, rules.agendas, command.country, command.goal);
    case 'agenda.drop':
      return validateDrop(state, command.country, command.index);
    case 'army.create':
    case 'army.assign':
    case 'army.release': {
      const ops = land?.rules.operations;
      if (!ops) return { ok: false, reason: 'The map is not loaded' };
      if (!Array.isArray(command.units) || command.units.length === 0) return { ok: false, reason: 'No formations chosen' };
      if (new Set(command.units).size !== command.units.length) return { ok: false, reason: 'A formation is listed twice' };
      for (const id of command.units) if (state.units[id]?.owner !== command.country) return { ok: false, reason: 'No such formation' };
      if (command.type === 'army.release') return { ok: true };
      if (command.type === 'army.create') {
        let count = 0;
        for (const id in state.armies) if (state.armies[id]!.owner === command.country) count++;
        if (count >= ops.maxArmiesPerCountry) return { ok: false, reason: `A country can have at most ${ops.maxArmiesPerCountry} armies` };
        if (command.units.length > armyCapacity(land!, undefined)) return { ok: false, reason: `An army can hold at most ${ops.maxUnitsPerArmy} formations` };
        return { ok: true };
      }
      const army = state.armies[command.army];
      if (!army || army.owner !== command.country) return { ok: false, reason: 'No such army' };
      if (new Set([...army.units, ...command.units]).size > armyCapacity(land!, army)) return { ok: false, reason: `An army can hold at most ${armyCapacity(land!, army)} formations` };
      return { ok: true };
    }
    case 'army.pincer': {
      if (!land?.rules.operations) return { ok: false, reason: 'The map is not loaded' };
      const { armies, target } = command;
      if (!Array.isArray(armies) || armies.length !== 2 || armies[0] === armies[1]) return { ok: false, reason: 'A pincer takes two different armies' };
      if (!Number.isInteger(target) || target <= 0 || !land.neighbours[target]) return { ok: false, reason: 'No such province' };
      const holder = state.control[target] ?? state.states[land.state[target]!]?.owner ?? '';
      if (holder === '' || friendsOf(state, command.country).has(holder)) return { ok: false, reason: 'The meeting point must be on ground the enemy holds' };
      for (const id of armies) {
        const army = state.armies[id];
        if (!army || army.owner !== command.country) return { ok: false, reason: 'No such army' };
        if (army.units.length === 0) return { ok: false, reason: 'Both armies need formations' };
        if (army.plan !== 'front') return { ok: false, reason: 'Give both armies a front before drawing a pincer' };
        if (army.enemy === '' ? !atWar(state, command.country, holder) : army.enemy !== holder) return { ok: false, reason: 'The meeting point must be held by the enemy both armies face' };
      }
      return { ok: true };
    }
    case 'army.disband':
    case 'army.front':
    case 'army.line':
    case 'army.arrow':
    case 'army.clearPlan':
    case 'army.execute':
    case 'army.fallback':
    case 'army.invade':
    case 'army.aggression': {
      const ops = land?.rules.operations;
      if (!ops || !land) return { ok: false, reason: 'The map is not loaded' };
      const army = state.armies[command.army];
      if (!army || army.owner !== command.country) return { ok: false, reason: 'No such army' };
      switch (command.type) {
        case 'army.front':
          if (command.enemy !== '' && (!state.countries[command.enemy] || command.enemy === command.country)) return { ok: false, reason: 'No such country to face' };
          if (!Array.isArray(command.sector) || command.sector.length > ops.maxSectorStates) return { ok: false, reason: `A sector can hold at most ${ops.maxSectorStates} states` };
          for (const s of command.sector) if (land.stateIndex[s] === undefined) return { ok: false, reason: 'No such state' };
          if (new Set(command.sector).size !== command.sector.length) return { ok: false, reason: 'A state is listed twice' };
          return { ok: true };
        case 'army.line':
          if (!Array.isArray(command.provinces) || command.provinces.length === 0) return { ok: false, reason: 'Paint at least one province' };
          if (command.provinces.length > ops.maxLineProvinces) return { ok: false, reason: `A line can hold at most ${ops.maxLineProvinces} provinces` };
          if (new Set(command.provinces).size !== command.provinces.length) return { ok: false, reason: 'A province is listed twice' };
          for (const p of command.provinces) {
            if (!Number.isInteger(p) || !land.neighbours[p] || p <= 0) return { ok: false, reason: 'No such province' };
            if (state.states[land.state[p]!]?.owner !== command.country && state.control[p] !== command.country) return { ok: false, reason: 'A defensive line must be drawn on ground your country holds' };
          }
          return { ok: true };
        case 'army.arrow':
          if (army.plan !== 'front') return { ok: false, reason: 'Give the army a front before drawing an offensive' };
          if (!ARROW_STYLES.includes(command.style)) return { ok: false, reason: 'Unknown kind of offensive' };
          if (command.target === 0) return { ok: true };
          if (!Number.isInteger(command.target) || command.target < 0 || !land.neighbours[command.target]) return { ok: false, reason: 'No such province' };
          if ((state.control[command.target] ?? state.states[land.state[command.target]!]?.owner) === command.country) return { ok: false, reason: 'The target must be ground your country does not hold' };
          return { ok: true };
        case 'army.execute':
          if (command.on && (army.plan !== 'front' || army.target === 0)) return { ok: false, reason: 'Draw an offensive arrow first' };
          return { ok: true };
        case 'army.aggression':
          return AGGRESSIONS.includes(command.aggression) ? { ok: true } : { ok: false, reason: 'Unknown setting' };
        case 'army.fallback':
          if (!ops.fallback) return { ok: false, reason: 'Fallback lines are not in this game' };
          if (!Array.isArray(command.provinces) || command.provinces.length > ops.maxLineProvinces) return { ok: false, reason: `A line can hold at most ${ops.maxLineProvinces} provinces` };
          if (new Set(command.provinces).size !== command.provinces.length) return { ok: false, reason: 'A province is listed twice' };
          for (const p of command.provinces) {
            if (!Number.isInteger(p) || !land.neighbours[p] || p <= 0) return { ok: false, reason: 'No such province' };
            if (state.states[land.state[p]!]?.owner !== command.country && state.control[p] !== command.country) return { ok: false, reason: 'A fallback line must be drawn on ground your country holds' };
          }
          return { ok: true };
        case 'army.invade': {
          if (!land.rules.landings?.armyPlan) return { ok: false, reason: 'Landings are not in this game' };
          if (command.target === 0) return army.invasion ? { ok: true } : { ok: false, reason: 'No landing plan to call off' };
          if (!Number.isInteger(command.target) || command.target < 0 || !land.neighbours[command.target]) return { ok: false, reason: 'No such province' };
          if (!land.seaOf[command.target]) return { ok: false, reason: 'The target must be on the coast' };
          const holder = state.control[command.target] ?? state.states[land.state[command.target]!]?.owner;
          if (!holder || holder === command.country || !atWar(state, command.country, holder)) return { ok: false, reason: 'The target must be held by a country you are at war with' };
          if (army.units.length === 0) return { ok: false, reason: 'The army has no formations' };
          if (portsTowards(state, land, command.country, command.target).length === 0) return { ok: false, reason: 'No port of your side has an open way by sea to that coast' };
          return { ok: true };
        }
        default:
          return { ok: true };
      }
    }
    case 'event.answer': {
      const waiting = state.events?.pending.find((p) => p.event === command.event && p.country === command.country);
      const rule = waiting && eventRuleOf(land, waiting);
      if (!rule || !land) return { ok: false, reason: 'No such event waiting for an answer' };
      if (!Number.isInteger(command.option) || !rule.options[command.option]) return { ok: false, reason: 'No such option' };
      return { ok: true };
    }
    case 'decision.take': {
      const check = decisionCheck(state, land, command.country, command.decision);
      return check.ok ? { ok: true } : check;
    }
    case 'trade.buy': {
      const why = checkDeal(state, rules, command.country, { resource: command.resource, seller: command.seller, tonnesDaily: command.tonnesDaily });
      if (why) return { ok: false, reason: why };
      if (land && rules.trade?.shipping && planWay(state, land, command.seller, command.country).link === 'none') return { ok: false, reason: 'There is no way to ship it to you: no open way overland and no ports on both sides' };
      return { ok: true };
    }
    case 'trade.embargo': {
      if (!rules.trade?.relations) return { ok: false, reason: 'Embargoes are not in these rules' };
      if (command.target === command.country || !state.countries[command.target]) return { ok: false, reason: 'Unknown country' };
      const has = hasEmbargo(state, command.country, command.target);
      if (command.on && has) return { ok: false, reason: 'You already have an embargo on them' };
      if (!command.on && !has) return { ok: false, reason: 'You have no embargo on them' };
      return { ok: true };
    }
    case 'production.licence': {
      if (command.cancel) return licenceFor(state, command.country, command.equipment)?.from === command.from ? { ok: true } : { ok: false, reason: 'No such licence' };
      const why = checkLicence(state, rules, command.country, command.from, command.equipment);
      if (why) return { ok: false, reason: why };
      return country.mandateMilli < licencePriceMilli(state, rules, command.country) ? { ok: false, reason: 'Not enough Mandate' } : { ok: true };
    }
    case 'trade.cancel':
      return Number.isInteger(command.index) && country.trades?.[command.index] ? { ok: true } : { ok: false, reason: 'No such deal' };
    case 'shipyard.queue':
      if (!rules.trade?.ships[command.kind]) return { ok: false, reason: 'Unknown ship' };
      if (command.kind !== 'convoy' && !land?.navy?.classes[command.kind]) return { ok: false, reason: 'Unknown ship' };
      if (shipyardCount(state, command.country) === 0) return { ok: false, reason: 'You have no shipyards' };
      if ((country.shipQueue?.length ?? 0) >= rules.trade.maxShipQueue) return { ok: false, reason: 'The ship queue is full' };
      return { ok: true };
    case 'shipyard.cancel':
      return Number.isInteger(command.index) && country.shipQueue?.[command.index] ? { ok: true } : { ok: false, reason: 'No such ship on order' };
    case 'unit.land': {
      if (command.by !== 'sea' && command.by !== 'air') return { ok: false, reason: 'Unknown kind of landing' };
      const why = checkLanding(state, land, command.country, command.unit, command.target, command.by);
      return why ? { ok: false, reason: why } : { ok: true };
    }
    case 'unit.sail': {
      const why = checkSail(state, land, command.country, command.unit, command.to);
      return why ? { ok: false, reason: why } : { ok: true };
    }
    case 'experience.doctrine': {
      const why = checkDoctrineBoost(state, land?.rules.experiencePools, rules.research, command.country, command.tech);
      return why ? { ok: false, reason: why } : { ok: true };
    }
    case 'unit.cancelLanding':
      return state.landings?.some((l) => l.unit === command.unit && state.units[l.unit]?.owner === command.country) ? { ok: true } : { ok: false, reason: 'No landing to call off' };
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
      if (!formationRule(state, land, command.formation)) return { ok: false, reason: 'Unknown formation' };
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
  if (isPoliticsCommand(command)) {
    applyPoliticsCommand(state, rules.politics!, command);
    return { ok: true };
  }
  if (isFormationCommand(command)) {
    applyFormationCommand(state, command, land!);
    return { ok: true };
  }
  if (isOptionsCommand(command)) {
    applyOptionsCommand(state, command);
    return { ok: true };
  }
  if (isPlayersCommand(command)) {
    applyPlayersCommand(state, command);
    return { ok: true };
  }
  if (isGeneralCommand(command)) {
    applyGeneralCommand(state, command, land);
    return { ok: true };
  }
  if (isWartimeCommand(command)) {
    applyWartimeCommand(state, command, land, rules.difficulty);
    return { ok: true };
  }
  if (isTreatyCommand(command)) {
    applyTreatyCommand(state, rules.politics!, command);
    return { ok: true };
  }
  if (isStrategyCommand(command)) {
    applyStrategyCommand(state, command);
    return { ok: true };
  }
  if (isResistanceCommand(command)) {
    applyResistanceCommand(state, command, land!);
    return { ok: true };
  }
  if (isRelationsCommand(command)) {
    applyRelationsCommand(state, rules.politics!, command, land);
    return { ok: true };
  }
  if (command.type === 'occupation.setLaw') {
    country.occupationLaw = command.law;
    return { ok: true };
  }
  switch (command.type) {
    case 'country.spendMandate':
      country.mandateMilli -= command.amountMilli;
      break;
    case 'country.rename':
      country.name = command.name;
      break;
    case 'construction.add':
      country.construction.push({ state: command.state, building: command.building, progressMilli: 0, ...(command.convert ? { convert: true as const } : {}), ...(command.building === 'navalBase' && land ? { province: navalBaseSite(state, land, command.state) } : {}) });
      break;
    case 'construction.cancel':
      country.construction.splice(command.index, 1);
      break;
    case 'construction.move': {
      const [project] = country.construction.splice(command.from, 1);
      country.construction.splice(command.to, 0, project!);
      break;
    }
    case 'production.move': {
      const [line] = country.production.splice(command.from, 1);
      country.production.splice(command.to, 0, line!);
      break;
    }
    case 'production.addLine': {
      const idle = command.arsenals ? (arsenalTotals(state)[command.country] ?? 0) - country.production.reduce((sum, l) => sum + l.arsenals, 0) : 0;
      country.production.push({ equipment: command.equipment, arsenals: Math.max(0, Math.min(command.arsenals ?? 0, idle)), efficiencyMilli: rules.lineEfficiencyStartMilli, progressMilli: 0 });
      break;
    }
    case 'production.setArsenals': {
      const line = country.production[command.index]!;
      line.efficiencyMilli = blendedEfficiency(rules, line, command.arsenals);
      line.arsenals = command.arsenals;
      break;
    }
    case 'production.removeLine':
      country.production.splice(command.index, 1);
      break;
    case 'production.switchLine': {
      const line = country.production[command.index]!;
      // Work done on the old item is lost; the men and machines keep part of what they learned.
      line.efficiencyMilli = switchedEfficiency(rules, line, command.equipment).efficiencyMilli;
      line.equipment = command.equipment;
      line.progressMilli = 0;
      break;
    }
    case 'unit.move': {
      const unit = state.units[command.unit]!;
      // A new first step starts from scratch; carrying on towards the same province keeps the ground covered.
      if (unit.path[0] !== command.path[0] || (command.rail === true) !== ((unit.railSteps ?? 0) > 0)) unit.progressMilli = 0;
      unit.path = [...command.path];
      // By train: as far as the way runs over its own or allied ground away from the enemy, then on foot.
      const rail = command.rail === true && land ? railStepsOf(state, land, unit.owner, unit.path) : 0;
      if (rail > 0) unit.railSteps = rail;
      else delete unit.railSteps;
      delete unit.planned;
      setMarching(state, unit.id, true);
      break;
    }
    case 'unit.stop': {
      const unit = state.units[command.unit]!;
      unit.path = [];
      unit.progressMilli = 0;
      delete unit.railSteps;
      delete unit.planned;
      setMarching(state, unit.id, false);
      break;
    }
    case 'diplomacy.declareWar':
      if (rules.politics && state.politics[command.country]) {
        declareWar(state, rules.politics, command.country, command.target);
        break;
      }
      startWar(state, undefined, command.country, state.countries[command.target]?.overlord || command.target);
      break;
    case 'diplomacy.makePeace':
      whitePeace(state, land, command.country, command.target);
      break;
    case 'diplomacy.lendLease': {
      // A stream over days by convoy where the rules say so; otherwise it arrives at once.
      if (rules.politics?.lendLease?.stream && land) {
        startShipment(state, rules.politics.lendLease.stream, command.country, command.target, command.equipment, command.amount, !!rules.resources[command.equipment]);
        break;
      }
      const raw = !!rules.resources[command.equipment];
      const to = raw ? state.countries[command.target]!.resourceStock : state.countries[command.target]!.stockpile;
      const from = raw ? country.resourceStock : country.stockpile;
      from[command.equipment] = (from[command.equipment] ?? 0) - command.amount;
      to[command.equipment] = (to[command.equipment] ?? 0) + command.amount;
      break;
    }
    case 'peace.submit': {
      const seat = conferenceFor(state, command.loser)!.seats.find((s) => s.country === command.country)!;
      seat.demands = command.demands.map((d) => (d.kind === 'take' ? { kind: 'take', state: d.state } : d.kind === 'liberate' ? { kind: 'liberate', country: d.country } : { kind: d.kind }));
      break;
    }
    case 'fleet.rebase': {
      const fleet = state.fleets[command.fleet]!;
      fleet.sea = fleetSea(land!, fleet);
      fleet.path = findSeaPath(land!, fleet.sea, land!.seaOf[command.base]!) ?? [];
      fleet.progressMilli = 0;
      fleet.dockAt = command.base;
      endMission(fleet);
      if (fleet.path.length === 0) enterPort(state, land!, fleet);
      break;
    }
    case 'fleet.mission':
    case 'fleet.admiral':
    case 'fleet.split':
    case 'fleet.merge':
      applyFleetOrder(state, land!, command);
      break;
    case 'fleet.sail': {
      const fleet = state.fleets[command.fleet]!;
      endMission(fleet);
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
      // The wing flies to its new field and rests until it is given a mission from there.
      const wing = state.wings[command.wing]!;
      // With rebase rules the ferry flight takes time (readyHour): the wing flies no mission until it has landed.
      const hours = rebaseHours(land!, land!.air!, wing.base, command.base);
      wing.base = command.base;
      wing.mission = 'rest';
      wing.target = '';
      if (hours > 0) {
        wing.readyHour = Math.max(wing.readyHour ?? 0, state.hour + hours);
        wing.ferrying = true;
      }
      break;
    }
    case 'wing.form':
      formWing(state, land!, command.country, command.plane, command.base);
      break;
    case 'intel.budget': {
      const country = state.countries[command.country]!;
      country.intelBureau = command.bureau;
      country.intelCounter = command.counter;
      break;
    }
    case 'intel.focus':
      state.countries[command.country]!.intelFocus = command.target;
      break;
    case 'intel.decrypt': {
      const country = state.countries[command.country]!;
      country.decryptTarget = command.target;
      country.decryptMilli = 0;
      break;
    }
    case 'wing.atomicStrike':
      atomicStrike(state, land!, command.country, command.wing, command.target);
      break;
    case 'missile.launch':
      launchMissiles(state, land!, command.country, command.target, command.count);
      break;
    case 'research.start':
      startResearch(state, rules.research!, command.country, command.tech, command.slot ?? country.research.active.length);
      break;
    case 'research.stop':
      stopResearch(state, command.country, command.tech);
      break;
    case 'agenda.pick':
      pickGoal(state, rules.agendas!, command.country, command.goal);
      break;
    case 'agenda.drop':
      dropGoal(state, rules.agendas, command.country, command.index);
      break;
    case 'army.create': {
      state.nextArmyId += 1;
      country.armiesRaised += 1;
      const army = newArmy(armyId(state.nextArmyId), command.country, country.armiesRaised, recallGeneral(state, command.country, nextGeneral(state, land!, command.country)));
      state.armies[army.id] = army;
      addUnitsToArmy(state, army, command.units);
      break;
    }
    case 'army.assign':
      addUnitsToArmy(state, state.armies[command.army]!, command.units);
      break;
    case 'army.release':
      releaseUnits(state, command.units);
      break;
    case 'army.disband':
      unlinkPincer(state, command.army);
      delete state.armies[command.army];
      break;
    case 'army.front': {
      const army = state.armies[command.army]!;
      // Facing the same enemy again keeps the planning done; a new enemy starts it afresh. An army that
      // goes from facing one enemy to every enemy on the same ground, or back, faces the same front still.
      const sameGround = army.enemy === command.enemy || ((army.enemy === '' || command.enemy === '') && command.sector.some((id) => army.sector.includes(id)));
      if (army.plan !== 'front' || !sameGround) { army.planningMilli = 0; army.target = 0; army.executing = false; unlinkPincer(state, army.id); }
      army.plan = 'front';
      army.enemy = command.enemy;
      army.sector = [...command.sector].sort();
      army.line = [];
      break;
    }
    case 'army.line': {
      const army = state.armies[command.army]!;
      if (army.plan !== 'line') army.planningMilli = 0;
      unlinkPincer(state, army.id);
      Object.assign(army, { plan: 'line', enemy: '', sector: [], line: [...command.provinces], target: 0, executing: false });
      break;
    }
    case 'army.arrow': {
      const army = state.armies[command.army]!;
      unlinkPincer(state, army.id);
      army.target = command.target;
      army.style = command.style;
      if (command.target === 0) army.executing = false;
      break;
    }
    case 'army.pincer': {
      const [a, b] = command.armies;
      // The same two armies sent at a new meeting point are still the same pincer.
      const since = state.armies[a]!.pincer === b ? state.armies[a]!.pincerHour : undefined;
      for (const [id, partner] of [[a, b], [b, a]] as const) {
        unlinkPincer(state, id);
        Object.assign(state.armies[id]!, { target: command.target, style: 'spearhead', pincerHour: since ?? state.hour });
        state.armies[id]!.pincer = partner;
      }
      break;
    }
    case 'army.clearPlan':
      unlinkPincer(state, command.army);
      Object.assign(state.armies[command.army]!, { plan: 'none', enemy: '', sector: [], line: [], target: 0, executing: false, planningMilli: 0 });
      break;
    case 'army.execute':
      state.armies[command.army]!.executing = command.on;
      break;
    case 'army.aggression':
      state.armies[command.army]!.aggression = command.aggression;
      break;
    case 'army.fallback': {
      const army = state.armies[command.army]!;
      if (command.provinces.length === 0) delete army.fallback;
      else army.fallback = [...command.provinces];
      break;
    }
    case 'army.invade': {
      const army = state.armies[command.army]!;
      if (army.invasion && state.landings) {
        // A new plan, or none: the old plan's landings being prepared are called off.
        const mine = new Set(army.units);
        state.landings = state.landings.filter((l) => !mine.has(l.unit));
        if (state.landings.length === 0) delete state.landings;
      }
      if (command.target === 0) delete army.invasion;
      else army.invasion = { target: command.target, since: state.hour };
      break;
    }
    case 'experience.doctrine':
      boostDoctrine(state, land!.rules.experiencePools!, rules.research!, command.country, command.tech);
      break;
    case 'event.answer':
      answerPending(state, land!, state.events!.pending.find((p) => p.event === command.event && p.country === command.country)!, command.option, rules);
      break;
    case 'decision.take': {
      const check = decisionCheck(state, land, command.country, command.decision);
      if (check.ok) takeDecision(state, land!, command.country, check.rule, rules);
      break;
    }
    case 'diplomacy.stopLendLease':
      country.lendLease!.splice(command.index, 1);
      if (country.lendLease!.length === 0) delete country.lendLease;
      break;
    case 'trade.buy': {
      // More of the same from the same seller adds to the deal already running.
      const same = country.trades?.find((d) => d.resource === command.resource && d.seller === command.seller);
      if (same) {
        same.tonnesDaily += command.tonnesDaily;
        delete same.link; // the convoys it needs change with the amount
      } else (country.trades ??= []).push({ resource: command.resource, seller: command.seller, tonnesDaily: command.tonnesDaily });
      break;
    }
    case 'trade.embargo':
      if (command.on) addEmbargo(state, command.country, command.target);
      else liftEmbargo(state, command.country, command.target);
      break;
    case 'production.licence':
      if (command.cancel) {
        country.licences = (country.licences ?? []).filter((l) => !(l.equipment === command.equipment && l.from === command.from));
        if (country.licences.length === 0) delete country.licences;
      } else {
        country.mandateMilli -= licencePriceMilli(state, rules, command.country);
        (country.licences ??= []).push({ equipment: command.equipment, from: command.from });
        country.licences.sort((a, b) => (a.equipment < b.equipment ? -1 : a.equipment > b.equipment ? 1 : 0));
      }
      break;
    case 'trade.cancel':
      country.trades!.splice(command.index, 1);
      if (country.trades!.length === 0) delete country.trades;
      break;
    case 'shipyard.queue':
      (country.shipQueue ??= []).push({ kind: command.kind, progressMilli: 0 });
      break;
    case 'fleet.refit': {
      const fleet = state.fleets[command.fleet]!;
      endMission(fleet);
      fleet.refitting = true;
      const costMilli = refitCost(land!.navy!, (kind) => rules.trade!.ships[kind]?.costMilli ?? 0, fleet);
      (country.shipQueue ??= []).push({ kind: REFIT, progressMilli: 0, fleet: fleet.id, costMilli });
      break;
    }
    case 'shipyard.cancel': {
      // A refit called off lets the fleet out of the yards as it was.
      const item = country.shipQueue![command.index]!;
      if (item.kind === REFIT && item.fleet && state.fleets[item.fleet]) delete state.fleets[item.fleet]!.refitting;
    }
      country.shipQueue!.splice(command.index, 1);
      if (country.shipQueue!.length === 0) delete country.shipQueue;
      break;
    case 'unit.land':
      orderLanding(state, land!, command.unit, command.target, command.by);
      break;
    case 'unit.sail':
      orderSail(state, land!, command.unit, command.to);
      break;
    case 'unit.cancelLanding':
      cancelLanding(state, command.unit);
      break;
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
      if (target.workshops + target.arsenals + (target.shipyards ?? 0) > target.slots) target.slots = target.workshops + target.arsenals + (target.shipyards ?? 0);
      break;
    }
    case 'cheat.spawn':
      addUnit(state, command.country, command.formation, command.province);
      break;
  }
  return { ok: true };
}

function isFormationCommand(command: Command): command is FormationCommand {
  return command.type.startsWith('template.') || command.type.startsWith('training.') || command.type === 'unit.setTemplate';
}

/** Stable ordering for commands due in the same hour. */
export function compareScheduled(a: ScheduledCommand, b: ScheduledCommand): number {
  return a.hour - b.hour || a.seq - b.seq;
}
