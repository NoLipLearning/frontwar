import { NAVAL_MISSIONS } from './missions';
import { checkConflicts } from './wars';
import { MAX_COOLDOWNS } from './strategy';
import type { EconomyRules } from './economy';
import { formationRule } from './formations';
import type { LandData } from './land';
import { LANDING_NEWS_CAP } from './landings';
import { MILLI, type GameState } from './state';

/**
 * Sanity alarms: things that must be true of any game, however it was played. The test tools
 * (tools/observe.ts) run these on computer-only games to find bugs nobody thought to test for.
 * Reading only; nothing here changes the game.
 */

/** One broken rule: a short code to group by, and what was found where. */
export interface Alarm {
  code: string;
  detail: string;
}

/** Most alarms of one kind listed for one check, so a single bug cannot bury the rest. */
const MAX_PER_CODE = 5;

/** Checks the whole game state. An empty list means nothing looks wrong. */
export function checkInvariants(state: GameState, rules: EconomyRules, land?: LandData): Alarm[] {
  const alarms: Alarm[] = [];
  const counts: Record<string, number> = {};
  const alarm = (code: string, detail: string) => {
    counts[code] = (counts[code] ?? 0) + 1;
    if (counts[code]! <= MAX_PER_CODE) alarms.push({ code, detail });
  };
  const whole = (n: unknown) => typeof n === 'number' && Number.isInteger(n);

  // Game rules chosen at set-up: only the known ones, each absent at its standard.
  for (const id in state.agendas) if ((state.agendas[id]!.skipped?.length ?? 0) > 3) alarm('agenda-skipped', `${id} keeps too many dropped goals`);
  if (state.options) {
    for (const key of Object.keys(state.options)) if (key !== 'ironman' && key !== 'agendas' && key !== 'computer') alarm('options', `Unknown game rule ${key}`);
    if (state.options.ironman !== undefined && state.options.ironman !== true) alarm('options', 'Ironman is stored only when on');
    if (state.options.agendas !== undefined && state.options.agendas !== 'free') alarm('options', `Unknown Agenda rule ${String(state.options.agendas)}`);
    if (state.options.computer !== undefined && state.options.computer !== 'free') alarm('options', `Unknown computer play rule ${String(state.options.computer)}`);
  }

  // Every number anywhere in the game must be a whole number (architecture rule 6), and nothing may be undefined.
  const walk = (value: unknown, path: string, depth: number) => {
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) alarm('not-a-number', `${path} is ${value}`);
      else if (!Number.isInteger(value)) alarm('fraction', `${path} is ${value}`);
      else if (!Number.isSafeInteger(value)) alarm('too-big', `${path} is ${value}`);
    } else if (value === undefined) {
      alarm('undefined', `${path} is undefined`);
    } else if (value !== null && typeof value === 'object' && depth < 12) {
      if (Array.isArray(value)) for (let i = 0; i < value.length; i++) walk(value[i], `${path}[${i}]`, depth + 1);
      else for (const key in value) walk((value as Record<string, unknown>)[key], `${path}.${key}`, depth + 1);
    }
  };
  walk(state, 'state', 0);

  for (const id in state.countries) {
    const c = state.countries[id]!;
    if (c.mandateMilli < 0) alarm('negative-mandate', `${id} has ${c.mandateMilli / MILLI} Mandate`);
    if (c.convoys < 0) alarm('negative-convoys', `${id} has ${c.convoys} convoys`);
    if (c.manpower < 0) alarm('negative-manpower', `${id} has ${c.manpower} men to call up`);
    for (const kind in c.stockpile) if (c.stockpile[kind]! < 0) alarm('negative-stockpile', `${id} has ${c.stockpile[kind]} ${kind}`);
    for (const kind in c.resourceStock) if (c.resourceStock[kind]! < 0) alarm('negative-resource', `${id} has ${c.resourceStock[kind]} ${kind}`);
    for (const kind in c.yardEfficiency ?? {}) {
      const e = c.yardEfficiency![kind]!;
      if (e < 0 || e > MILLI || !rules.trade?.ships[kind]) alarm('bad-yard-efficiency', `${id} builds ${kind} at ${e} thousandths`);
    }
    if (c.construction.length > rules.maxQueueLength) alarm('queue-too-long', `${id} has ${c.construction.length} building sites`);
    for (const p of c.construction) if (p.convert && !rules.conversions?.[p.building]) alarm('unknown-conversion', `${id} is converting a factory into ${p.building}`);
    if (c.production.length > rules.maxProductionLines) alarm('too-many-lines', `${id} has ${c.production.length} production lines`);
    if (land && c.training.length > land.rules.training.maxQueue) alarm('queue-too-long', `${id} has ${c.training.length} formations in training`);
    const stream = rules.politics?.lendLease?.stream;
    if (c.lendLease && (c.lendLease.length === 0 || (stream && c.lendLease.length > stream.maxShipments))) alarm('too-many-shipments', `${id} has ${c.lendLease.length} lend-lease shipments`);
    for (const s of c.lendLease ?? []) if (s.left <= 0 || s.daily <= 0 || s.delivered < 0 || s.lost < 0 || !state.countries[s.to]) alarm('bad-shipment', `${id} sends ${s.left} ${s.equipment} to ${s.to}`);
    for (const d of c.trades ?? []) if ((d.convoys ?? 0) < 0 || (d.arrivedMilli ?? 0) < 0 || (d.arrivedMilli ?? 0) > MILLI) alarm('bad-deal', `${id} buys ${d.resource} from ${d.seller}: ${d.convoys} convoys, ${d.arrivedMilli} arrived`);
    const licenceCap = rules.trade?.relations?.licence.maxPerCountry ?? 0;
    if (c.licences && (c.licences.length === 0 || c.licences.length > licenceCap)) alarm('unbounded', `${id} holds ${c.licences.length} licences`);
    for (let i = 0; i < (c.licences?.length ?? 0); i++) {
      const l = c.licences![i]!;
      if (!state.countries[l.from] || l.from === id) alarm('unknown-country', `${id} makes ${l.equipment} under licence from ${l.from}`);
      if (i > 0 && c.licences![i - 1]!.equipment >= l.equipment) alarm('unsorted', `${id}'s licences are not sorted by equipment`);
    }
    if (c.overlord && !state.countries[c.overlord]) alarm('unknown-country', `${id}'s overlord ${c.overlord} does not exist`);
    if (c.overlord === id) alarm('own-overlord', `${id} is its own overlord`);
  }

  const arsenalsUsed: Record<string, number> = {};
  for (const id in state.countries) arsenalsUsed[id] = state.countries[id]!.production.reduce((n, l) => n + l.arsenals, 0);
  // The most a country can have at work: its own Arsenals and those in states it occupies. Who may use
  // an occupied Arsenal changes during a day and lines are trimmed the next, so both are allowed here.
  const arsenalsOwned: Record<string, number> = {};
  for (const id in state.states) {
    const s = state.states[id]!;
    if (!state.countries[s.owner]) alarm('unknown-country', `state ${id} belongs to ${s.owner}, which does not exist`);
    if (s.workshops < 0 || s.arsenals < 0 || s.infrastructure < 0 || s.slots < 0) alarm('negative-building', `state ${id}: ${s.workshops} Workshops, ${s.arsenals} Arsenals, roads ${s.infrastructure}, ${s.slots} slots`);
    if (s.unrestMilli !== undefined && (!Number.isInteger(s.unrestMilli) || s.unrestMilli <= 0 || s.unrestMilli > MILLI)) alarm('unrest', `state ${id} has unrest ${s.unrestMilli}`);
    if (s.bombedMilli !== undefined && (!Number.isInteger(s.bombedMilli) || s.bombedMilli <= 0 || s.bombedMilli > MILLI)) alarm('bomb-damage', `state ${id} has bomb damage ${s.bombedMilli}`);
    if (!state.countries[s.owner]) alarm('off-the-map', `state ${id} belongs to ${s.owner}, which is not a country`);
    // Industry research may double a state's slots (`stateSlots`), and a state taken from a better-researched owner keeps what it has.
    if (s.workshops + s.arsenals + (s.shipyards ?? 0) > 2 * s.slots) alarm('over-built', `state ${id} has ${s.workshops + s.arsenals + (s.shipyards ?? 0)} factories and Shipyards in ${s.slots} slots (at most twice that with research)`);
    if (s.infrastructure > rules.buildings.infrastructure.maxLevel) alarm('over-built', `state ${id} has roads of level ${s.infrastructure}`);
    if (s.population < 0) alarm('negative-people', `state ${id} has ${s.population} people`);
    arsenalsOwned[s.owner] = (arsenalsOwned[s.owner] ?? 0) + s.arsenals;
    if (s.unrestMilli !== undefined && (!Number.isInteger(s.unrestMilli) || s.unrestMilli <= 0 || s.unrestMilli > MILLI)) alarm('occupation', `state ${id} remembers unrest of ${s.unrestMilli}`);
    const occ = state.occupation[id];
    if (occ) {
      for (const value of [occ.resistanceMilli, occ.complianceMilli, occ.yieldMilli]) if (!Number.isInteger(value) || value < 0 || value > MILLI) alarm('occupation', `state ${id} has an occupation figure of ${value}`);
      if (!state.countries[occ.occupier]) alarm('unknown-country', `state ${id} is occupied by ${occ.occupier}, which does not exist`);
      if (occ.annexed && occ.occupier !== s.owner) alarm('occupation', `state ${id} is marked unsettled under ${occ.occupier} but belongs to ${s.owner}`);
    }
    const occupier = state.occupation[id]?.occupier;
    if (occupier && occupier !== s.owner) arsenalsOwned[occupier] = (arsenalsOwned[occupier] ?? 0) + s.arsenals;
  }
  for (const id in arsenalsUsed) {
    if (arsenalsUsed[id]! > (arsenalsOwned[id] ?? 0)) alarm('phantom-arsenals', `${id} has ${arsenalsUsed[id]} Arsenals at work but has ${arsenalsOwned[id] ?? 0}`);
  }

  for (const country in state.diplomacy.collaboration ?? {}) {
    const by = state.diplomacy.collaboration![country]!;
    if (!state.countries[country] || !state.countries[by] || by === country) alarm('occupation', `collaboration government in ${country} by ${by}`);
  }

  const unitsOf: Record<string, number> = {};
  for (const id in state.units) {
    const u = state.units[id]!;
    unitsOf[u.owner] = (unitsOf[u.owner] ?? 0) + 1;
    if (!state.countries[u.owner]) alarm('unknown-country', `formation ${id} belongs to ${u.owner}, which does not exist`);
    if (u.strengthMilli < 0 || u.strengthMilli > MILLI) alarm('strength-out-of-range', `formation ${id} is at ${u.strengthMilli / 10}% strength`);
    if (u.organisationMilli < 0 || u.organisationMilli > MILLI) alarm('strength-out-of-range', `formation ${id} is at ${u.organisationMilli / 10}% organisation`);
    if (u.fedMilli !== undefined && (!Number.isInteger(u.fedMilli) || u.fedMilli < 0 || u.fedMilli >= MILLI)) alarm('strength-out-of-range', `formation ${id} keeps a supply of ${u.fedMilli} thousandths`);
    if (u.experienceMilli !== undefined && (u.experienceMilli < 0 || u.experienceMilli > MILLI)) alarm('strength-out-of-range', `formation ${id} has ${u.experienceMilli / 10}% experience`);
    if (land) {
      if (!land.state[u.province]) alarm('off-the-map', `formation ${id} stands in province ${u.province}, which is not land`);
      if (!formationRule(state, land, u.formation)) alarm('unknown-design', `formation ${id} uses design ${u.formation}, which does not exist`);
      for (const step of u.path) if (!land.state[step]) alarm('off-the-map', `formation ${id} is marching to province ${step}, which is not land`);
    }
  }
  if (land) for (const id in unitsOf) if (unitsOf[id]! > land.rules.maxUnitsPerCountry) alarm('too-many-formations', `${id} has ${unitsOf[id]} formations`);
  for (const id of state.marching) if (!state.units[id]) alarm('ghost', `a formation that no longer exists (${id}) is still listed as marching`);

  for (const id in state.wings) {
    const w = state.wings[id]!;
    if (w.planes < 0) alarm('negative-aircraft', `wing ${id} has ${w.planes} aircraft`);
    if (!state.countries[w.owner]) alarm('unknown-country', `wing ${id} belongs to ${w.owner}, which does not exist`);
    if (!state.states[w.base]) alarm('off-the-map', `wing ${id} is based in ${w.base}, which does not exist`);
    if (w.experienceMilli !== undefined && (w.experienceMilli < 0 || w.experienceMilli > (land?.air?.experience?.maxMilli ?? MILLI))) alarm('wing-experience', `wing ${id} has ${w.experienceMilli / 10}% experience`);
    if (w.aces !== undefined && (!Number.isInteger(w.aces) || w.aces < 1 || (land?.air?.experience && w.aces > land.air.experience.aces.maxPerWing))) alarm('unbounded', `wing ${id} has ${w.aces} aces`);
  }
  if (land?.air?.experience) {
    const aces: Record<string, number> = {};
    for (const id in state.wings) aces[state.wings[id]!.owner] = (aces[state.wings[id]!.owner] ?? 0) + (state.wings[id]!.aces ?? 0);
    for (const c in aces) if (aces[c]! > land.air.experience.aces.maxPerCountry) alarm('unbounded', `${c} has ${aces[c]} aces`);
  }
  for (const key in state.mines ?? {}) {
    const n = state.mines[key]!;
    if (!Number.isInteger(n) || n <= 0 || n > 100_000) alarm('mines', `mines ${key} at ${n}`);
  }
  for (const id in state.fleets) {
    const f = state.fleets[id]!;
    if (!state.countries[f.owner]) alarm('unknown-country', `fleet ${id} belongs to ${f.owner}, which does not exist`);
    for (const kind in f.ships) if (f.ships[kind]! < 0) alarm('negative-ships', `fleet ${id} has ${f.ships[kind]} ${kind}`);
    if (f.planesLost !== undefined && f.planesLost <= 0) alarm('carrier-planes', `fleet ${id} has ${f.planesLost} carrier aircraft missing`);
    if (f.mission !== undefined && !NAVAL_MISSIONS.includes(f.mission)) alarm('fleet-mission', `fleet ${id} has an unknown mission ${f.mission}`);
    if (f.area && (f.area.length === 0 || f.area.length > 12)) alarm('fleet-mission', `fleet ${id} has a mission area of ${f.area.length} zones`);
    if (f.admiral && (f.admiral.skill < 1 || f.admiral.skill > 5 || (f.admiral.traits?.length ?? 0) > 5)) alarm('admiral', `fleet ${id} has admiral ${f.admiral.name} with skill ${f.admiral.skill}`);
  }
  for (const id in state.armies) {
    const a = state.armies[id]!;
    if (!state.countries[a.owner]) alarm('unknown-country', `army ${id} belongs to ${a.owner}, which does not exist`);
    if (a.fallback && (a.fallback.length === 0 || a.fallback.length > (land?.rules.operations?.maxLineProvinces ?? 80))) alarm('army-plan', `army ${id} has a fallback line of ${a.fallback.length} provinces`);
    if (a.invasion && (!Number.isInteger(a.invasion.target) || a.invasion.target <= 0 || a.invasion.since > state.hour)) alarm('army-plan', `army ${id} plans a landing on ${a.invasion.target} from hour ${a.invasion.since}`);
    if (a.pincer !== undefined && (state.armies[a.pincer]?.pincer !== id || state.armies[a.pincer]!.owner !== a.owner)) alarm('army-plan', `army ${id} is in a pincer with ${a.pincer}, which is not in one with it`);
    for (const u of a.units) if (state.units[u]?.owner !== a.owner) alarm('ghost', `army ${id} of ${a.owner} lists formation ${u}, which ${state.units[u] ? `belongs to ${state.units[u]!.owner}` : 'no longer exists'}`);
  }

  const seen = new Set<string>();
  for (const war of state.wars) {
    const [a, b] = war.split('|');
    if (!a || !b || !state.countries[a] || !state.countries[b]) alarm('bad-war', `war "${war}" names a country that does not exist`);
    if (a === b) alarm('bad-war', `${a} is at war with itself`);
    if (seen.has(war)) alarm('bad-war', `war "${war}" is listed twice`);
    seen.add(war);
  }
  for (const problem of checkConflicts(state)) alarm('bad-war', problem);
  for (const province in state.control) {
    if (!state.countries[state.control[province]!]) alarm('unknown-country', `province ${province} is held by ${state.control[province]}, which does not exist`);
  }

  for (const id in state.countries) {
    const c = state.countries[id]!;
    if ((c.commandMilli ?? 0) < 0) alarm('negative-command', `${id} has ${c.commandMilli} command power`);
    if ((c.garrison ?? 0) < 0) alarm('negative-garrison', `${id} has ${c.garrison} men on garrison duty`);
    const xpCap = land?.rules.experiencePools?.max;
    if (c.experience) for (const pool of ['army', 'navy', 'air'] as const) {
      const v = c.experience[pool];
      if (!Number.isInteger(v) || v < 0 || (xpCap !== undefined && v > xpCap * 1000)) alarm('experience', `${id} has ${v} ${pool} experience (thousandths)`);
    }
    const top = land?.rules.operations?.command?.maxMilli;
    if (top !== undefined && (c.commandMilli ?? 0) > top) alarm('over-command', `${id} has ${c.commandMilli} command power, more than the most allowed`);
  }
  for (const id in state.units) {
    const u = state.units[id]!;
    if (u.volunteerOf && !state.countries[u.volunteerOf]) alarm('unknown-country', `formation ${id} volunteers for ${u.volunteerOf}, which does not exist`);
    const dugIn = land?.rules.combat.digIn?.maxMilli;
    if (u.dugInMilli !== undefined && (!Number.isInteger(u.dugInMilli) || u.dugInMilli < 0 || (dugIn !== undefined && u.dugInMilli > dugIn))) alarm('strength-out-of-range', `formation ${id} has ${u.dugInMilli / 10}% dug in`);
    if (u.railSteps !== undefined && (!Number.isInteger(u.railSteps) || u.railSteps < 1 || u.railSteps > u.path.length)) alarm('strength-out-of-range', `formation ${id} rides the train ${u.railSteps} steps of a ${u.path.length}-step march`);
    if (u.exileOf && !state.countries[u.exileOf]) alarm('unknown-country', `formation ${id} is in exile from ${u.exileOf}, which does not exist`);
  }

  // Lists that must stay short until 2100 (architecture rule 9).
  if ((state.diplomacy.accessGrants?.length ?? 0) > 2000) alarm('unbounded', `${state.diplomacy.accessGrants!.length} grants of military access are on record`);
  if (state.peaceLog.length > 20) alarm('unbounded', `the peace record has ${state.peaceLog.length} entries`);
  if (land?.air?.atomic && state.atomicStrikes.length > land.air.atomic.maxRecord) alarm('unbounded', `the record of atomic strikes has ${state.atomicStrikes.length} entries`);
  if (state.conferences.length > 50) alarm('unbounded', `${state.conferences.length} peace conferences are open at once`);
  if (state.diplomacy.offers.length > 500) alarm('unbounded', `${state.diplomacy.offers.length} diplomatic offers are waiting`);
  for (const id of Object.keys(state.strategy ?? {})) if (!state.countries[id]) alarm('unbounded', `the computer keeps a plan for ${id}, which is gone`);
  for (const id of Object.keys(state.strategy ?? {})) if (Object.keys(state.strategy![id]!.cooldowns ?? {}).length > MAX_COOLDOWNS) alarm('unbounded', `the computer remembers more than ${MAX_COOLDOWNS} targets to wait on for ${id}`);
  if ((state.diplomacy.guaranteeOffers?.length ?? 0) > 500) alarm('unbounded', `${state.diplomacy.guaranteeOffers!.length} guarantee requests are waiting`);
  if ((state.diplomacy.treatyOffers?.length ?? 0) > 500) alarm('unbounded', `${state.diplomacy.treatyOffers!.length} treaty offers are waiting`);
  for (const [key, until] of Object.entries(state.diplomacy.treaties ?? {})) {
    const [a, b] = key.split('|');
    if (!a || !b || a >= b) alarm('bad-war', `treaty key ${key} is not a sorted pair`);
    if (!Number.isInteger(until)) alarm('fraction', `treaty ${key} ends on day ${until}`);
  }
  const embargoes = state.diplomacy.embargoes;
  if (embargoes && embargoes.length === 0) alarm('unbounded', 'an empty embargo list is kept');
  for (let i = 0; i < (embargoes?.length ?? 0); i++) {
    const [by, target] = embargoes![i]!.split('>');
    if (!by || !target || by === target || !state.countries[by] || !state.countries[target]) alarm('unknown-country', `embargo ${embargoes![i]} names a country that is gone`);
    if (i > 0 && embargoes![i - 1]! >= embargoes![i]!) alarm('unsorted', 'the embargo list is not sorted');
  }
  // Diplomacy in depth (relations.ts): bounded lists, sensible numbers, countries that exist.
  const d = state.diplomacy;
  for (const [key, v] of Object.entries(d.opinion ?? {})) {
    const [a, b] = key.split('>');
    if (!a || !b || !state.countries[a] || !state.countries[b]) alarm('unknown-country', `opinion kept for ${key}`);
    if (Math.abs(v) > 100000) alarm('out-of-range', `remembered opinion ${key} is ${v}`);
  }
  if (Object.keys(d.opinion ?? {}).length > 20000) alarm('unbounded', `${Object.keys(d.opinion!).length} remembered opinions`);
  for (const [id, v] of Object.entries(d.autonomy ?? {})) {
    if (!state.countries[id] || !state.countries[id]!.overlord) alarm('unknown-country', `autonomy kept for ${id}, which is no subject`);
    if (v < 0 || v > 1000) alarm('out-of-range', `${id}'s autonomy is ${v}`);
  }
  if ((d.improving?.length ?? 0) > 2000 || (d.risings?.length ?? 0) > 1000 || (d.peaceOffers?.length ?? 0) > 500) alarm('unbounded', 'too many diplomatic orders or peace offers');
  for (const id in state.units) {
    const u = state.units[id]!;
    if (u.expedition && !u.volunteerOf) alarm('unknown-country', `formation ${id} is lent by nobody`);
  }
  if ((state.events?.pending.length ?? 0) > 400) alarm('unbounded', `${state.events!.pending.length} events wait for an answer`);
  if ((state.landingNews?.length ?? 0) > LANDING_NEWS_CAP) alarm('unbounded', `${state.landingNews!.length} landing reports are kept`);
  if ((state.landings?.length ?? 0) > 500) alarm('unbounded', `${state.landings!.length} landings are being prepared`);

  // The game's own bookkeeping: the clock, the dice, and lists that other rules trust to be in order.
  if (!whole(state.hour) || state.hour < 0) alarm('bad-clock', `the game hour is ${state.hour}`);
  if (!whole(state.rngState) || state.rngState < 0 || state.rngState > 0xffffffff) alarm('bad-dice', `the state of the dice is ${state.rngState}`);
  for (const p in state.strain ?? {}) if (!whole(state.strain![p]!) || state.strain![p]! <= 0) { alarm('bad-dice', `the battle for province ${p} has ${state.strain![p]} broken defenders`); break; }
  for (const p in state.fortunes ?? {}) {
    const f = state.fortunes![p]!;
    if (!Array.isArray(f) || f.length !== 3 || !f.every(whole) || Math.abs(f[1]) > MILLI || Math.abs(f[2]) > MILLI) { alarm('bad-dice', `the fortunes of the battle for province ${p} are ${JSON.stringify(f)}`); break; }
  }
  for (let i = 1; i < state.marching.length; i++) if (state.marching[i - 1]! >= state.marching[i]!) { alarm('out-of-order', `the list of marching formations is out of order at ${state.marching[i]}`); break; }
  for (const id in state.countries) {
    const reserve = state.countries[id]!.reserveGenerals ?? [];
    if (new Set(reserve.map((g) => g.name)).size !== reserve.length || reserve.some((g) => g.name === '' || !whole(g.skill))) alarm('general', `${id}'s reserve generals are ${JSON.stringify(reserve.map((g) => g.name))}`);
  }
  const armyOf: Record<string, string> = {};
  for (const id in state.armies) {
    const g = state.armies[id]!.general;
    if (g.logistics !== undefined && (!whole(g.logistics) || g.logistics < 1 || g.logistics > 5)) alarm('general', `army ${id}'s general ${g.name} has logistics ${g.logistics}`);
    if (g.logisticsDays !== undefined && (!whole(g.logisticsDays) || g.logisticsDays < 0)) alarm('general', `army ${id}'s general ${g.name} has ${g.logisticsDays} days short of supply`);
    for (const u of state.armies[id]!.units) {
      if (armyOf[u] !== undefined) alarm('ghost', `formation ${u} is listed in two armies (${armyOf[u]} and ${id})`);
      armyOf[u] = id;
    }
  }
  for (const id in state.countries) {
    const c = state.countries[id]!;
    if (c.recruitable < 0) alarm('negative-manpower', `${id} could call up ${c.recruitable} men in all`);
    if ((c.fallen ?? 0) < 0) alarm('negative-manpower', `${id} has ${c.fallen} fallen men`);
    for (const line of c.production) if (line.arsenals < 0 || line.progressMilli < 0 || line.efficiencyMilli < 0 || (line.materialMilli !== undefined && (line.materialMilli < 0 || line.materialMilli >= MILLI))) alarm('bad-line', `${id}'s line of ${line.equipment}: ${line.arsenals} Arsenals, progress ${line.progressMilli}, efficiency ${line.efficiencyMilli}, materials ${line.materialMilli}`);
    for (const order of c.training) {
      if (order.daysLeft < 0) alarm('bad-training', `${id} has a formation with ${order.daysLeft} days of training left`);
      if (land && !formationRule(state, land, order.template)) alarm('unknown-design', `${id} trains a formation of design ${order.template}, which does not exist`);
    }
    const done = c.research.done;
    for (let i = 1; i < done.length; i++) if (done[i - 1]! >= done[i]!) { alarm('out-of-order', `${id}'s finished technologies are out of order or listed twice at ${done[i]}`); break; }
    for (const project of c.research.active) if (done.includes(project.tech)) alarm('bad-research', `${id} is researching ${project.tech}, which it has finished`);
    const support = state.politics[id]?.popularity;
    if (support) {
      let total = 0;
      for (const ideology in support) total += support[ideology as keyof typeof support]!;
      if (total !== MILLI) alarm('bad-politics', `support for the ideologies in ${id} adds up to ${total / 10}%`);
    }
  }
  const factionOf: Record<string, string> = {};
  for (const id in state.diplomacy.factions) {
    const faction = state.diplomacy.factions[id]!;
    if (!faction.members.includes(faction.leader)) alarm('bad-faction', `faction ${id} is led by ${faction.leader}, who is not a member`);
    for (const member of faction.members) {
      if (!state.countries[member]) alarm('unknown-country', `faction ${id} lists ${member}, which does not exist`);
      if (factionOf[member] !== undefined) alarm('bad-faction', `${member} is in two factions (${factionOf[member]} and ${id})`);
      factionOf[member] = id;
    }
  }
  for (const id in state.wings) {
    const w = state.wings[id]!;
    if (w.planes > w.size) alarm('over-strength', `wing ${id} has ${w.planes} aircraft of ${w.size}`);
    if (w.target !== '' && !state.states[w.target]) alarm('off-the-map', `wing ${id} flies over ${w.target}, which does not exist`);
  }
  for (const id in state.occupation) if (!state.states[id]) alarm('off-the-map', `an occupation is on record for ${id}, which is not a state`);
  if (land) {
    for (const id in state.fleets) {
      const f = state.fleets[id]!;
      if (f.sea < 0 || f.sea >= land.seaNeighbours.length) alarm('off-the-map', `fleet ${id} is in sea zone ${f.sea}, which does not exist`);
      for (const zone of f.path) if (zone <= 0 || zone >= land.seaNeighbours.length) alarm('off-the-map', `fleet ${id} is sailing to sea zone ${zone}, which does not exist`);
    }
    for (const key in state.control) {
      const province = Number(key);
      const region = state.states[land.state[province] ?? ''];
      if (!region) alarm('off-the-map', `province ${key} is held by ${state.control[province]} but is not land`);
      else if (region.owner === state.control[province]) alarm('stale-control', `province ${key} is marked as held by ${region.owner}, who owns it anyway`);
    }
    for (const id in state.units) if (state.units[id]!.path.length > land.rules.maxPathLength) alarm('unbounded', `formation ${id} has ${state.units[id]!.path.length} provinces still to march`);
  }

  for (const code in counts) if (counts[code]! > MAX_PER_CODE) alarms.push({ code, detail: `...and ${counts[code]! - MAX_PER_CODE} more of this kind` });
  return alarms;
}
