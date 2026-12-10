import { HOURS_PER_DAY } from './calendar';
import { addUnit, removeUnit, setMarching, unitCount, warKey, type LandData } from './land';
import { MILLI, sortedIds, type CountryId, type GameState, type StateId } from './state';
import { areAllied, callToArms, factionOf, joinLeaderWars, logEvent, startWar } from './politics';
import { conflictsOf, joinWar, leaveAllWars, makePeaceBetween, sideOf } from './wars';

/**
 * Events and decisions.
 *
 * An event is a moment of history put to one country as a choice: accept a demand or refuse it,
 * protest or march. It fires on its date once its conditions hold, waits for an answer, and if
 * none comes within `answerDays` the country's historical choice is taken. Decisions are a menu
 * of actions any country may take for Mandate, each with a wait before it can be taken again.
 *
 * Both are data (data/rules/events.json), passed in as `LandData.events`. Their text lives in
 * src/ui/lang/events.en.ts. Nothing here grows without a bound: each event fires once, and the
 * record of decisions holds one entry per country and decision.
 */

export type EventEffect =
  /** These states go to `to`, if the event's country still owns them. Its formations there go home to its capital. */
  | { type: 'transferStates'; states: StateId[]; to: CountryId }
  /** The event's country is swallowed by `to`: its states change hands and its forces are disbanded. */
  | { type: 'annexedBy'; to: CountryId }
  /** `attacker` goes to war with `target` (either may be '@', the event's country). Allies, guarantors and subjects are called in on both sides, unless the war is `limited`: then only the two fight. */
  | { type: 'war'; attacker: CountryId; target: CountryId; limited?: boolean }
  | { type: 'mandate'; amountMilli: number }
  /** `by` ('@' for the event's country) promises to fight for `of` if it is attacked. */
  | { type: 'guarantee'; by: CountryId; of: CountryId }
  /** `country` ('@' for the event's country) joins the faction `of` belongs to, and with it the wars of its leader. Nothing happens if `of` has no faction or `country` already has one. */
  | { type: 'joinFactionOf'; country: CountryId; of: CountryId }
  /** `a` and `b` make peace: each leaves the wars in which it faces the other (both leaders: the war ends). A truce follows. */
  | { type: 'peace'; a: CountryId; b: CountryId }
  /** `country` joins every war `of` is fighting, on its side, unless it would face itself or a friend. */
  | { type: 'joinWarsOf'; country: CountryId; of: CountryId };

export interface EventRule {
  id: string;
  country: CountryId;
  /** The first day it can fire, as YYYY-MM-DD. */
  date: string;
  /** Countries that must still own land. */
  exists?: CountryId[];
  /** Pairs that must not be at war with each other. */
  atPeace?: [CountryId, CountryId][];
  /** Pairs that must be at war with each other. */
  atWar?: [CountryId, CountryId][];
  /** Earlier answers it needs, as `event:option`. */
  after?: string[];
  /** States the event's country must still own. */
  owns?: StateId[];
  options: { id: string; effects: EventEffect[] }[];
  /** The option the computer, and anyone who does not answer, takes: what happened in history. */
  historical: number;
}

export type DecisionEffect =
  /** New formations of this kind at the capital. */
  | { type: 'raise'; formation: string; count: number }
  /** One more Arsenal in the capital's state, if it has room. */
  | { type: 'arsenal' }
  /** One more level of infrastructure in the capital's state. */
  | { type: 'infrastructure' }
  /** One more level of forts in the capital's state, up to 5. */
  | { type: 'forts' }
  /** Merchant ships taken into service as convoys. */
  | { type: 'convoys'; count: number }
  /** Men added to the manpower pool at once. */
  | { type: 'manpower'; amount: number }
  /** Command power, in thousandths. */
  | { type: 'command'; amountMilli: number };

export interface DecisionRule {
  id: string;
  costMilli: number;
  /** Days before it can be taken again. */
  cooldownDays: number;
  /** Only while the country is at war. */
  atWarOnly?: boolean;
  effects: DecisionEffect[];
}

export interface EventsData {
  /** Days a country has to answer before its historical choice is made for it. */
  answerDays: number;
  events: EventRule[];
  decisions: DecisionRule[];
}

/** Events waiting for an answer, events answered (as `event:option`), and when each decision was last taken (`country|decision` to hour). */
export interface EventsState {
  pending: { event: string; country: CountryId; hour: number }[];
  done: string[];
  decisions: Record<string, number>;
}

const empty = (): EventsState => ({ pending: [], done: [], decisions: {} });

/** Hours from 1 January 1936 to the start of a YYYY-MM-DD day. Whole numbers only. */
export function hourOfDate(date: string): number {
  const [y0, m, d] = date.split('-').map(Number) as [number, number, number];
  const y = m <= 2 ? y0 - 1 : y0;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (m > 2 ? m - 3 : m + 9) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  const days1970 = era * 146097 + doe - 719468;
  return (days1970 + 12419) * HOURS_PER_DAY;
}

function ownsLand(state: GameState, country: CountryId): boolean {
  for (const id in state.states) if (state.states[id]!.owner === country) return true;
  return false;
}

function fighting(state: GameState, a: CountryId, b: CountryId): boolean {
  return state.wars.includes(warKey(a, b));
}

function ready(state: GameState, rule: EventRule): boolean {
  const record = state.events!;
  if (!ownsLand(state, rule.country)) return false;
  if (rule.exists?.some((c) => !ownsLand(state, c))) return false;
  if (rule.atPeace?.some(([a, b]) => fighting(state, a, b))) return false;
  if (rule.atWar?.some(([a, b]) => !fighting(state, a, b))) return false;
  if (rule.after?.some((a) => !record.done.includes(a))) return false;
  if (rule.owns?.some((s) => state.states[s]?.owner !== rule.country)) return false;
  return true;
}

/** Once a day: fire events whose time has come, and answer for anyone who has let one wait too long. */
export function dailyEvents(state: GameState, land: LandData): void {
  const data = land.events;
  if (!data) return;
  const record = (state.events ??= empty());
  const answered = new Set(record.done.map((d) => d.slice(0, d.lastIndexOf(':'))));
  for (const rule of data.events) {
    if (answered.has(rule.id) || record.pending.some((p) => p.event === rule.id)) continue;
    if (state.hour < hourOfDate(rule.date) || !ready(state, rule)) continue;
    record.pending.push({ event: rule.id, country: rule.country, hour: state.hour });
  }
  const late = state.hour - data.answerDays * HOURS_PER_DAY;
  for (const waiting of [...record.pending]) {
    if (waiting.hour > late) continue;
    const rule = data.events.find((e) => e.id === waiting.event);
    if (rule) answerEvent(state, land, rule, rule.historical);
  }
}

/** Applies one answer to an event. The caller has checked it is pending. */
export function answerEvent(state: GameState, land: LandData, rule: EventRule, option: number): void {
  const record = (state.events ??= empty());
  record.pending = record.pending.filter((p) => p.event !== rule.id);
  record.done.push(`${rule.id}:${rule.options[option]!.id}`);
  // Conditions may have changed while it waited: a demand on land already gone does nothing.
  if (!ownsLand(state, rule.country)) return;
  const me = (c: CountryId) => (c === '@' ? rule.country : c);
  for (const effect of rule.options[option]!.effects) {
    if (effect.type === 'transferStates') transferStates(state, land, rule.country, effect.states, effect.to);
    else if (effect.type === 'annexedBy') annex(state, land, rule.country, effect.to);
    else if (effect.type === 'war') {
      const a = me(effect.attacker), b = me(effect.target);
      if (a !== b && ownsLand(state, a) && ownsLand(state, b) && !fighting(state, a, b)) {
        startWar(state, land.politicsRules, a, b, { limited: !!effect.limited, why: 'event' });
      }
    } else if (effect.type === 'guarantee') {
      const by = me(effect.by), of = me(effect.of), key = `${by}>${of}`;
      if (by !== of && ownsLand(state, by) && ownsLand(state, of) && !fighting(state, by, of) && !state.diplomacy.guarantees.includes(key)) {
        state.diplomacy.guarantees = [...state.diplomacy.guarantees, key].sort();
        logEvent(state, 'guarantee', by, of);
      }
    } else if (effect.type === 'joinFactionOf') {
      const who = me(effect.country);
      const faction = factionOf(state, effect.of);
      if (faction && !factionOf(state, who) && ownsLand(state, who) && !faction.members.some((m) => fighting(state, who, m))) {
        faction.members = [...faction.members, who].sort();
        // The newcomer joins its leader's wars; the faction is called to the newcomer's own.
        joinLeaderWars(state, faction, who);
        if (land.politicsRules) {
          for (const conflict of conflictsOf(state, who)) {
            const side = sideOf(conflict, who)!;
            for (const m of faction.members) if (!sideOf(conflict, m)) callToArms(state, land.politicsRules, conflict.id, who, m, side);
          }
        }
        logEvent(state, 'factionJoined', who, faction.leader, faction.name);
      }
    } else if (effect.type === 'peace') {
      const a = me(effect.a), b = me(effect.b);
      if (a !== b && fighting(state, a, b)) {
        const truceDays = land.peace?.truceDays ?? 0;
        for (const key of makePeaceBetween(state, new Set([a]), new Set([b]))) if (truceDays > 0) (state.diplomacy.truces ??= {})[key] = Math.floor(state.hour / HOURS_PER_DAY) + truceDays;
      }
    } else if (effect.type === 'joinWarsOf') {
      const who = me(effect.country), of = me(effect.of);
      if (who !== of && ownsLand(state, who)) {
        for (const conflict of conflictsOf(state, of)) {
          const side = sideOf(conflict, of)!;
          if (sideOf(conflict, who) || conflict[side === 'attackers' ? 'defenders' : 'attackers'].some((f) => areAllied(state, who, f))) continue;
          joinWar(state, conflict.id, who, side, 'event');
        }
      }
    } else if (effect.type === 'mandate') {
      const country = state.countries[rule.country]!;
      country.mandateMilli = Math.max(0, country.mandateMilli + effect.amountMilli);
    }
  }
}

function transferStates(state: GameState, land: LandData, from: CountryId, states: StateId[], to: CountryId): void {
  if (!state.countries[to]) return;
  const moved = new Set<StateId>();
  for (const id of states) {
    const region = state.states[id];
    if (!region || region.owner !== from) continue;
    region.owner = to;
    moved.add(id);
    for (const p of land.provincesOfState[id] ?? []) delete state.control[p];
  }
  if (moved.size === 0) return;
  // The loser's formations in the land handed over go home.
  const capital = state.countries[from]?.capital ?? 0;
  const home = capital > 0 && state.states[land.state[capital]!]?.owner === from ? capital : 0;
  for (const id of sortedIds(state.units)) {
    const unit = state.units[id]!;
    if (unit.owner !== from || !moved.has(land.state[unit.province]!)) continue;
    if (home === 0) { removeUnit(state, id); continue; }
    unit.province = home;
    unit.path = [];
    unit.progressMilli = 0;
    setMarching(state, id, false);
  }
}

function annex(state: GameState, land: LandData, from: CountryId, to: CountryId): void {
  if (!state.countries[to]) return;
  transferStates(state, land, from, sortedIds(state.states).filter((id) => state.states[id]!.owner === from), to);
  for (const id of sortedIds(state.units)) if (state.units[id]!.owner === from) removeUnit(state, id);
  for (const id of sortedIds(state.fleets)) if (state.fleets[id]!.owner === from) delete state.fleets[id];
  for (const id of sortedIds(state.wings)) if (state.wings[id]!.owner === from) delete state.wings[id];
  for (const id of sortedIds(state.armies)) if (state.armies[id]!.owner === from) delete state.armies[id];
  leaveAllWars(state, from);
  for (const p of Object.keys(state.control).map(Number)) if (state.control[p] === from) delete state.control[p];
}

/** Whether a country may take a decision now, and if not why. */
export function decisionCheck(state: GameState, land: LandData | undefined, country: CountryId, id: string): { ok: true; rule: DecisionRule } | { ok: false; reason: string } {
  const rule = land?.events?.decisions.find((d) => d.id === id);
  if (!rule) return { ok: false, reason: 'Unknown decision' };
  const c = state.countries[country]!;
  if (c.mandateMilli < rule.costMilli) return { ok: false, reason: 'Not enough Mandate' };
  if (rule.atWarOnly && !state.wars.some((w) => w.split('|').includes(country))) return { ok: false, reason: 'Only in wartime' };
  const last = state.events?.decisions[`${country}|${id}`];
  if (last !== undefined && state.hour < last + rule.cooldownDays * HOURS_PER_DAY) {
    return { ok: false, reason: `Can be taken again in ${Math.ceil((last + rule.cooldownDays * HOURS_PER_DAY - state.hour) / HOURS_PER_DAY)} days` };
  }
  if (c.capital === 0 || state.states[land!.state[c.capital]!]?.owner !== country) return { ok: false, reason: 'Needs your capital' };
  return { ok: true, rule };
}

/** Takes a decision the caller has checked. */
export function takeDecision(state: GameState, land: LandData, country: CountryId, rule: DecisionRule): void {
  const c = state.countries[country]!;
  c.mandateMilli -= rule.costMilli;
  (state.events ??= empty()).decisions[`${country}|${rule.id}`] = state.hour;
  const region = state.states[land.state[c.capital]!]!;
  for (const effect of rule.effects) {
    if (effect.type === 'raise') {
      for (let i = 0; i < effect.count && unitCount(state, country) < land.rules.maxUnitsPerCountry; i++) addUnit(state, country, effect.formation, c.capital);
    } else if (effect.type === 'arsenal') {
      if (region.workshops + region.arsenals < region.slots) region.arsenals += 1;
    } else if (effect.type === 'infrastructure') {
      region.infrastructure = Math.min(5, region.infrastructure + 1);
    } else if (effect.type === 'forts') {
      region.forts = Math.min(5, (region.forts ?? 0) + 1);
    } else if (effect.type === 'convoys') {
      c.convoys += effect.count;
    } else if (effect.type === 'manpower') {
      c.manpower += effect.amount;
    } else if (effect.type === 'command') {
      c.commandMilli = Math.min(land.rules.operations?.command?.maxMilli ?? effect.amountMilli, (c.commandMilli ?? 0) + effect.amountMilli);
    }
  }
}

/** Mandate as whole points, for messages. */
export const mandatePoints = (milli: number) => Math.floor(milli / MILLI);
