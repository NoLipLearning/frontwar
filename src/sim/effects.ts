import { HOURS_PER_DAY } from './calendar';
import { startCondition, type Modifiers } from './agenda';
import type { EconomyRules } from './economy';
import { addUnit, removeUnit, setMarching, unitCount, type LandData } from './land';
import { areAllied, callToArms, installLeader, enemiesOf, factionOf, guarantorsOf, isAtWar, joinLeaderWars, logEvent, logLand, overlordOf, shiftPopularity, startWar, subjectsOf } from './politics';
import { conflictsOf, joinWar, leaveAllWars, otherSide, sideOf, syncWars } from './wars';
import { MILLI, sortedIds, type CountryId, type GameState, type StateId } from './state';
import { whitePeace } from './peace';
import { agreeTreaty, askGuarantee, breakTreaty, dropGuaranteeOffer, underTreaty } from './treaties';
import { isPlayer } from './options';

/**
 * What happens in the world when an event is answered, a decision is taken or an Agenda goal
 * pays out, where it reaches beyond the country's own economy: stability and opinion at home,
 * Alarm, treaties, guarantees, factions, war goals, wars, territorial demands and handing land
 * over. Events, decisions and Agendas share these, so a goal can do what an event can.
 *
 * In every country field, '@' means the country the event, decision or goal belongs to.
 */
export type WorldEffect =
  /** Stability or war support of `country` (default '@') moves for good, in thousandths. */
  | { type: 'stability'; milli: number; country?: CountryId }
  | { type: 'warSupport'; milli: number; country?: CountryId }
  /** Support for an ideology grows by `milli` (thousandths), taken evenly from the others. */
  | { type: 'popularity'; ideology: string; milli: number; country?: CountryId }
  /** World Alarm moves by `milli` (thousandths). */
  | { type: 'alarm'; milli: number }
  /** `by` promises to fight for `of` if it is attacked. */
  | { type: 'guarantee'; by: CountryId; of: CountryId }
  | { type: 'endGuarantee'; by: CountryId; of: CountryId }
  /** `country` joins the faction `of` belongs to, and with it the wars of its leader. Nothing happens if `of` has no faction or `country` already has one. */
  | { type: 'joinFactionOf'; country: CountryId; of: CountryId }
  /** `country` joins every war `of` is fighting, on its side, unless it would face itself or a friend. */
  | { type: 'joinWarsOf'; country: CountryId; of: CountryId }
  | { type: 'leaveFaction'; country: CountryId }
  /** A non-aggression treaty between `a` and `b` for `days` (the treaty rules' length if absent). */
  | { type: 'treaty'; a: CountryId; b: CountryId; days?: number }
  /** The treaty between `a` and `b` ends; `a` pays for breaking it if `paid`. */
  | { type: 'breakTreaty'; a: CountryId; b: CountryId; paid?: boolean }
  /** `by` gets a war goal on `on`, as if it had prepared one. */
  | { type: 'warGoal'; by: CountryId; on: CountryId }
  /** `attacker` goes to war with `target`. Allies, guarantors and subjects are called in on both sides, unless the war is `limited`: then only the two fight. A treaty between them is torn up. */
  | { type: 'war'; attacker: CountryId; target: CountryId; limited?: boolean }
  /** `a` makes peace with `b` (with every enemy if `b` is absent), as a white peace with a truce. */
  | { type: 'peace'; a: CountryId; b?: CountryId }
  /** Equipment or convoys handed from the country's own store to `to`, as much as it has up to `amount`. */
  | { type: 'give'; to: CountryId; equipment?: string; amount: number }
  /** More raw material a year from a state of the country (the capital's if not named), in thousand tonnes. */
  | { type: 'resource'; resource: string; amount: number; state?: StateId }
  /** `levels` more infrastructure, up to 5, in each of these states the country owns: roads and railways built up in a region. */
  | { type: 'infrastructureIn'; states: StateId[]; levels: number }
  /** `from` demands these states from their owner, who is asked: give them up, or `from` gets a war goal. */
  | { type: 'demand'; from: CountryId; states: StateId[] }
  /** These states go to `to` if `from` (default '@') still owns them. Its formations there go home. */
  | { type: 'transferStates'; states: StateId[]; to: CountryId; from?: CountryId }
  /** `country` (default '@') is swallowed by `to`: its states change hands and its forces are disbanded. */
  | { type: 'annexedBy'; to: CountryId; country?: CountryId }
  /** Formations of this design gather at the capital. */
  /** New formations at the capital of `country` ('@' or absent: the country the effect is for), such as volunteers sent abroad. */
  | { type: 'raise'; formation: string; count: number; country?: CountryId }
  | { type: 'manpower'; amount: number }
  | { type: 'equipment'; equipment: string; amount: number }
  | { type: 'convoys'; count: number }
  /** Command power, in thousandths. */
  | { type: 'command'; amountMilli: number }
  /** Mandate, in thousandths. */
  | { type: 'mandate'; amountMilli: number }
  /**
   * New people at the top of `country` (default '@'): a head of government, a head of state, a ruling
   * party, and optionally the government's ideology (a political path). Nothing changes that is not named.
   */
  | { type: 'leader'; government?: string; state?: string; party?: string; ideology?: string; /** Only if this person now holds the seat being changed (the head of government, or the head of state when no government is named): a historical change does not overwrite a leader the player chose. */ ifLeader?: string; country?: CountryId }
  /** A Condition from the events or Agenda data on `country` (default '@'), for `days` (0: until ended). */
  | { type: 'condition'; condition: string; days: number; country?: CountryId }
  | { type: 'endCondition'; condition: string; country?: CountryId };

export const WORLD_EFFECTS: ReadonlyArray<WorldEffect['type']> = [
  'stability', 'warSupport', 'popularity', 'alarm', 'guarantee', 'endGuarantee', 'joinFactionOf', 'joinWarsOf', 'leaveFaction', 'treaty', 'breakTreaty', 'warGoal',
  'war', 'peace', 'give', 'resource', 'infrastructureIn', 'demand', 'transferStates', 'annexedBy', 'raise', 'manpower', 'equipment', 'convoys', 'command', 'mandate', 'leader', 'condition', 'endCondition',
];

export function isWorldEffect(effect: { type: string }): effect is WorldEffect {
  return (WORLD_EFFECTS as readonly string[]).includes(effect.type);
}

/** What effects need besides the state. Without `land` nothing that touches the map happens. */
export interface EffectContext {
  land?: LandData;
  rules?: EconomyRules;
  /** Conditions defined by the events data, looked up before the Agenda book's. */
  conditions?: Record<string, Modifiers>;
}

const today = (state: GameState) => Math.floor(state.hour / HOURS_PER_DAY);

export function ownsLand(state: GameState, country: CountryId): boolean {
  for (const id in state.states) if (state.states[id]!.owner === country) return true;
  return false;
}

const clamp = (milli: number) => Math.min(MILLI, Math.max(0, milli));

/** Applies one effect for `self`. Effects that no longer make sense (a country gone, a war already on) do nothing. */
export function applyWorldEffect(state: GameState, ctx: EffectContext, self: CountryId, effect: WorldEffect): void {
  const me = (c: CountryId | undefined) => (c === undefined || c === '@' ? self : c);
  const own = state.countries[self];
  switch (effect.type) {
    case 'stability': case 'warSupport': {
      const p = state.politics[me(effect.country)];
      if (!p) break;
      if (effect.type === 'stability') p.stabilityBaseMilli = clamp(p.stabilityBaseMilli + effect.milli);
      else p.warSupportBaseMilli = clamp(p.warSupportBaseMilli + effect.milli);
      break;
    }
    case 'popularity': {
      const p = state.politics[me(effect.country)];
      const ideologies = ctx.rules?.politics?.ideologies;
      // '@' is the government's own ideology.
      const ideology = effect.ideology === '@' ? p?.ideology ?? '' : effect.ideology;
      if (p && ideologies?.includes(ideology)) {
        // Gains come from the others in proportion; losses go back to them, largest first.
        if (effect.milli >= 0) shiftPopularity(p.popularity, ideologies, ideology, effect.milli);
        else {
          const move = Math.min(-effect.milli, p.popularity[ideology] ?? 0);
          p.popularity[ideology] = (p.popularity[ideology] ?? 0) - move;
          const others = ideologies.filter((i) => i !== ideology).sort((a, b) => (p.popularity[b] ?? 0) - (p.popularity[a] ?? 0) || (a < b ? -1 : 1));
          p.popularity[others[0]!] = (p.popularity[others[0]!] ?? 0) + move;
        }
      }
      break;
    }
    case 'alarm':
      if (state.diplomacy) state.diplomacy.alarmMilli = clamp(state.diplomacy.alarmMilli + effect.milli);
      break;
    case 'guarantee': {
      const by = me(effect.by), of = me(effect.of), key = `${by}>${of}`;
      if (by !== of && ownsLand(state, by) && ownsLand(state, of) && !isAtWar(state, by, of) && !state.diplomacy.guarantees.includes(key)) {
        // Another country's goal or event cannot promise in a person's name: they are asked.
        if (by !== self && isPlayer(state, by)) { askGuarantee(state, by, of, ctx.rules?.politics?.treaty?.offerDays ?? 30); break; }
        state.diplomacy.guarantees = [...state.diplomacy.guarantees, key].sort();
        logEvent(state, 'guarantee', by, of);
      }
      break;
    }
    case 'endGuarantee': {
      dropGuaranteeOffer(state, me(effect.by), me(effect.of));
      const key = `${me(effect.by)}>${me(effect.of)}`;
      if (state.diplomacy.guarantees.includes(key)) {
        state.diplomacy.guarantees = state.diplomacy.guarantees.filter((g) => g !== key);
        logEvent(state, 'guaranteeEnded', me(effect.by), me(effect.of));
      }
      break;
    }
    case 'joinFactionOf':
      joinFactionOf(state, ctx.rules, me(effect.country), me(effect.of), self);
      break;
    case 'joinWarsOf':
      joinWarsOf(state, me(effect.country), me(effect.of));
      break;
    case 'leaveFaction': {
      const who = me(effect.country);
      const f = factionOf(state, who);
      if (!f || f.leader === who) break; // a leader leaving is a matter for the faction rules, not an event
      f.members = f.members.filter((m) => m !== who);
      // As when it leaves by its own order: it does not walk back in the next week.
      state.diplomacy.leftFaction = { ...(state.diplomacy.leftFaction ?? {}), [who]: today(state) };
      logEvent(state, 'factionLeft', who, f.leader, f.name);
      break;
    }
    case 'treaty': {
      const a = me(effect.a), b = me(effect.b);
      if (ownsLand(state, a) && ownsLand(state, b) && !underTreaty(state, a, b)) agreeTreaty(state, self, a, b, effect.days ?? ctx.rules?.politics?.treaty?.days ?? 1825, ctx.rules?.politics?.treaty?.offerDays ?? 30);
      break;
    }
    case 'breakTreaty':
      breakTreaty(state, effect.paid ? ctx.rules?.politics?.treaty : undefined, me(effect.a), me(effect.b));
      break;
    case 'warGoal': {
      const by = me(effect.by), on = me(effect.on);
      const p = state.politics[by];
      if (!p || by === on || !ownsLand(state, on) || isAtWar(state, by, on) || p.warGoals.some((g) => g.target === on)) break;
      p.warGoals.push({ target: on, untilDay: today(state) + (ctx.rules?.politics?.justify.warGoalDays ?? 365) });
      p.justifying = p.justifying.filter((j) => j.target !== on);
      logEvent(state, 'warGoal', by, on);
      break;
    }
    case 'war':
      effectWar(state, ctx.rules, me(effect.attacker), me(effect.target), effect.limited ?? false);
      break;
    case 'peace': {
      const a = me(effect.a);
      const enemies = effect.b !== undefined ? [me(effect.b)] : enemiesOf(state, a);
      for (const b of enemies) if (isAtWar(state, a, b)) whitePeace(state, ctx.land, a, b);
      break;
    }
    case 'give': {
      const to = state.countries[me(effect.to)];
      if (!own || !to || to === own || !ownsLand(state, me(effect.to))) break;
      if (effect.equipment) {
        const n = Math.min(effect.amount, own.stockpile[effect.equipment] ?? 0);
        if (n <= 0) break;
        own.stockpile[effect.equipment] = (own.stockpile[effect.equipment] ?? 0) - n;
        to.stockpile[effect.equipment] = (to.stockpile[effect.equipment] ?? 0) + n;
      } else {
        const n = Math.min(effect.amount, own.convoys);
        own.convoys -= n;
        to.convoys += n;
      }
      break;
    }
    case 'resource': {
      const capitalState = own && own.capital > 0 ? ctx.land?.state[own.capital] : undefined;
      const id = effect.state && state.states[effect.state]?.owner === self ? effect.state : capitalState;
      const region = id ? state.states[id] : undefined;
      if (!region || region.owner !== self) break;
      region.resources[effect.resource] = Math.max(0, (region.resources[effect.resource] ?? 0) + effect.amount);
      break;
    }
    case 'infrastructureIn':
      for (const id of [...effect.states].sort()) {
        const region = state.states[id];
        if (region?.owner === self) region.infrastructure = Math.max(region.infrastructure, Math.min(5, region.infrastructure + effect.levels));
      }
      break;
    case 'demand':
      if (ctx.land) makeDemand(state, me(effect.from), effect.states);
      break;
    case 'transferStates':
      if (ctx.land) logLand(state, me(effect.from), me(effect.to), transferStates(state, ctx.land, me(effect.from), effect.states, me(effect.to)));
      break;
    case 'annexedBy':
      if (ctx.land && state.countries[me(effect.to)] && me(effect.country) !== me(effect.to) && ownsLand(state, me(effect.country))) {
        annex(state, ctx.land, me(effect.country), me(effect.to));
        logEvent(state, 'annexed', me(effect.country), me(effect.to));
      }
      break;
    case 'raise': {
      const land = ctx.land, to = me(effect.country), them = state.countries[to];
      if (!them || !land || them.capital === 0 || state.states[land.state[them.capital]!]?.owner !== to) break;
      for (let i = 0; i < effect.count && unitCount(state, to) < land.rules.maxUnitsPerCountry; i++) addUnit(state, to, effect.formation, them.capital);
      break;
    }
    case 'manpower':
      if (own) own.manpower = Math.max(0, own.manpower + effect.amount);
      break;
    case 'equipment':
      if (own) own.stockpile[effect.equipment] = Math.max(0, (own.stockpile[effect.equipment] ?? 0) + effect.amount);
      break;
    case 'convoys':
      if (own) own.convoys = Math.max(0, own.convoys + effect.count);
      break;
    case 'command': {
      if (!own) break;
      const max = ctx.land?.rules.operations?.command?.maxMilli ?? Number.MAX_SAFE_INTEGER;
      own.commandMilli = Math.max(0, Math.min(max, (own.commandMilli ?? 0) + effect.amountMilli));
      break;
    }
    case 'leader': {
      const who = me(effect.country);
      const p = state.politics[who];
      if (!p) break;
      if (effect.ifLeader !== undefined && effect.ifLeader !== (effect.government !== undefined ? p.headOfGovernment : p.headOfState)) break;
      if (effect.ideology && ctx.rules?.politics?.ideologies.includes(effect.ideology) && effect.ideology !== p.ideology) {
        p.ideology = effect.ideology;
        p.justifying = [];
        // A democracy gets an election date; others none that matters.
        if (effect.ideology === 'democratic' && p.nextElectionDay < 0) p.nextElectionDay = today(state) + (ctx.rules.politics.electionEveryDays ?? 1461);
      }
      installLeader(state, who, { government: effect.government, state: effect.state, party: effect.party });
      break;
    }
    case 'mandate':
      if (own) own.mandateMilli = Math.max(0, own.mandateMilli + effect.amountMilli);
      break;
    case 'condition': {
      const modifiers = ctx.conditions?.[effect.condition] ?? ctx.rules?.agendas?.conditions[effect.condition];
      if (!modifiers) break;
      if (!state.countries[me(effect.country)]) break;
      startCondition(state, me(effect.country), effect.condition, modifiers, effect.days > 0 ? today(state) + effect.days : -1, ctx.rules?.agendas?.rules.maxConditions ?? 8);
      break;
    }
    case 'endCondition': {
      const agenda = state.agendas[me(effect.country)];
      if (agenda) agenda.conditions = agenda.conditions.filter((c) => c.id !== effect.condition);
      break;
    }
  }
}

// ---------------------------------------------------------------- wars and factions

/** Opens a war the way an event or goal does: no war goal needed, and a treaty between the two is torn up. Allies are bound or called as for a declaration (`startWar` in politics.ts). */
export function effectWar(state: GameState, rules: EconomyRules | undefined, a: CountryId, b: CountryId, limited: boolean): void {
  if (a === b || !ownsLand(state, a) || !ownsLand(state, b) || isAtWar(state, a, b)) return;
  breakTreaty(state, undefined, a, b);
  startWar(state, rules?.politics, a, b, { limited, why: 'event' });
}

function joinFactionOf(state: GameState, rules: EconomyRules | undefined, who: CountryId, of: CountryId, self: CountryId): void {
  const faction = factionOf(state, of);
  if (!faction || factionOf(state, who) || !ownsLand(state, who) || faction.members.some((m) => isAtWar(state, who, m))) return;
  // A person who leads the faction is asked, unless it was their own goal or event that brought the newcomer in.
  if (faction.leader !== self && isPlayer(state, faction.leader)) {
    const d = state.diplomacy, limits = rules?.politics?.faction;
    if (limits && d.offers.length < limits.maxOffers && !d.offers.some((o) => o.faction === faction.id && (o.from === who || o.to === who))) {
      d.offers.push({ id: ++d.nextOfferId, kind: 'request', from: who, to: faction.leader, faction: faction.id, untilDay: Math.floor(state.hour / HOURS_PER_DAY) + limits.offerDays });
    }
    return;
  }
  faction.members = [...faction.members, who].sort();
  // The newcomer joins its leader's wars; the faction is called to the newcomer's own.
  joinLeaderWars(state, faction, who);
  if (rules?.politics) {
    for (const conflict of conflictsOf(state, who)) {
      const side = sideOf(conflict, who)!;
      for (const m of faction.members) if (!sideOf(conflict, m)) callToArms(state, rules.politics, conflict.id, who, m, side);
    }
  }
  logEvent(state, 'factionJoined', who, faction.leader, faction.name);
}

/** `who` joins every war `of` is fighting, on its side, unless it would face itself or a friend. */
function joinWarsOf(state: GameState, who: CountryId, of: CountryId): void {
  if (who === of || !ownsLand(state, who)) return;
  for (const conflict of conflictsOf(state, of)) {
    const side = sideOf(conflict, of)!;
    if (sideOf(conflict, who) || conflict[otherSide(side)].some((f) => areAllied(state, who, f))) continue;
    joinWar(state, conflict.id, who, side, 'event', false);
    for (const sub of subjectsOf(state, who)) if (!sideOf(conflict, sub)) joinWar(state, conflict.id, sub, side, 'subject', false);
    syncWars(state);
  }
}

// ---------------------------------------------------------------- land changing hands

/** Hands the states `from` still owns to `to`, and says which they were. */
export function transferStates(state: GameState, land: LandData, from: CountryId, states: StateId[], to: CountryId): StateId[] {
  if (!state.countries[to] || from === to) return [];
  const moved = new Set<StateId>();
  for (const id of states) {
    const region = state.states[id];
    if (!region || region.owner !== from) continue;
    region.owner = to;
    moved.add(id);
    for (const p of land.provincesOfState[id] ?? []) delete state.control[p];
  }
  if (moved.size === 0) return [];
  const old = state.countries[from];
  if (old) old.construction = old.construction.filter((p) => !moved.has(p.state));
  // The loser's formations in the land handed over go home.
  const capital = state.countries[from]?.capital ?? 0;
  const home = capital > 0 && state.states[land.state[capital]!]?.owner === from ? capital : 0;
  for (const id of sortedIds(state.units)) {
    const unit = state.units[id]!;
    if (unit.owner !== from || !moved.has(land.state[unit.province]!)) continue;
    if (home === 0) { removeUnit(state, id); continue; }
    unit.province = home;
    delete unit.dugInMilli;
    unit.path = [];
    unit.progressMilli = 0;
    setMarching(state, id, false);
  }
  return [...moved];
}

export function annex(state: GameState, land: LandData, from: CountryId, to: CountryId): void {
  if (!state.countries[to] || from === to) return;
  transferStates(state, land, from, sortedIds(state.states).filter((id) => state.states[id]!.owner === from), to);
  for (const id of sortedIds(state.units)) if (state.units[id]!.owner === from) removeUnit(state, id);
  for (const id of sortedIds(state.fleets)) if (state.fleets[id]!.owner === from) delete state.fleets[id];
  for (const id of sortedIds(state.wings)) if (state.wings[id]!.owner === from) delete state.wings[id];
  for (const id of sortedIds(state.armies)) if (state.armies[id]!.owner === from) delete state.armies[id];
  leaveAllWars(state, from);
  for (const p of Object.keys(state.control).map(Number)) if (state.control[p] === from) delete state.control[p];
}

// ---------------------------------------------------------------- territorial demands

/** The pending event that puts `from`'s demand to the owner of the land. */
export const demandEventId = (from: CountryId) => `demand.${from}`;

/**
 * Puts a demand for land to its owner as an event: give it up, or the demander gets a war
 * goal. States the demander already owns are left out; if they belong to several countries,
 * the one holding most of them is asked. One demand from each country may wait at a time.
 */
export function makeDemand(state: GameState, from: CountryId, states: StateId[]): void {
  const counts: Record<CountryId, number> = {};
  for (const id of states) {
    const owner = state.states[id]?.owner;
    if (owner && owner !== from) counts[owner] = (counts[owner] ?? 0) + 1;
  }
  let target = '';
  for (const c of sortedIds(counts)) if (target === '' || counts[c]! > counts[target]!) target = c;
  if (target === '' || isAtWar(state, from, target) || !ownsLand(state, from)) return;
  // A subject's land is asked of its overlord.
  const asked = overlordOf(state, target) || target;
  const record = (state.events ??= { pending: [], done: [], decisions: {} });
  const id = demandEventId(from);
  if (record.pending.some((p) => p.event === id)) return;
  record.pending.push({ event: id, country: asked, hour: state.hour, from, states: states.filter((s) => state.states[s]?.owner === target).sort() });
  logEvent(state, 'demand', from, target);
}

/**
 * Would the computer give in to a demand? Only when the demander and its friends are more than
 * twice as strong on the map as the country asked and everyone who has promised to defend it,
 * and the land asked for is no more than half of what it owns; more than that only against five to one.
 */
export function wouldYield(state: GameState, asked: CountryId, from: CountryId, states: StateId[]): boolean {
  const formations: Record<CountryId, number> = {};
  for (const id in state.units) formations[state.units[id]!.owner] = (formations[state.units[id]!.owner] ?? 0) + 1;
  const side = (c: CountryId, extra: CountryId[]) => {
    const all = new Set([c, ...subjectsOf(state, c), ...(factionOf(state, c)?.members ?? []), ...extra]);
    let n = 0;
    for (const x of all) n += formations[x] ?? 0;
    return n;
  };
  const defence = side(asked, guarantorsOf(state, asked));
  const threat = side(from, []);
  let owned = 0;
  for (const id in state.states) if (state.states[id]!.owner === asked) owned += 1;
  // More than half its land, or all of it, it gives up only to crushing odds, as Austria did in 1938.
  return states.length * 2 <= owned ? threat > defence * 2 : threat > defence * 5;
}
