import { HOURS_PER_DAY } from './calendar';
import { READY_ORGANISATION_MILLI, ownArmyOf, portGuards, roundFor, type AiRound } from './ai';
import type { Command } from './commands';
import { note, noting } from './diary';
import { battleForecaster, friendsOf, type LandData, type UnitState } from './land';
import { beachesToStorm, closedStrait, convoysInLandings, hasNavalSuperiority, sailKm } from './landings';
import type { ArmyState } from './operations';
import { MILLI, sortedIds, type CountryId, type GameState } from './state';
import { coolingDown, forcesHeldBack, heldBack, offensiveOf, type Strategy } from './strategy';
import type { ProvinceId } from './world';

/**
 * The computer's landing forces, looked at once a week while at war: a whole army goes ashore
 * together, as the great landings did, instead of one formation here and one there.
 *
 * - The army: one whose formations have no enemy they can march to, however far, over their side's
 *   ground. An army with a land front never leaves it for a landing. A share of the country's
 *   formations stays home while an enemy fleet could land there (`landings.ship.homeKeepMilli`).
 * - The coast: scored in points by its open beaches, a port at hand, the enemy formations near it,
 *   the way on to the enemy's capital and the voyage (`landings.ai.force`). Only when no open coast
 *   will do is a guarded one stormed, and only at good odds (`landings.assault.ai`).
 * - The army's landing plan (`army.invade`) does the rest: march to port, a month of preparation,
 *   ashore on the same day, then a front inland. The usual war plan sends the armies that follow.
 */
export function planInvasionOrders(state: GameState, land: LandData, country: CountryId, given?: AiRound, strategy?: Strategy): Command[] {
  const rules = land.rules.landings, force = rules?.ai?.force, own = state.countries[country];
  if (!rules?.armyPlan || !force || !own) return [];
  const round = roundFor(state, land, given);
  const foes = round.enemies.get(country);
  if (!foes || foes.size === 0) return [];
  const commands: Command[] = [];
  // The staff's study of an assault on a guarded beach, made only when one is thought of.
  let forecast: ReturnType<typeof battleForecaster> | undefined;
  const oddsAt = (beach: ProvinceId, units: UnitState[]) => {
    forecast ??= battleForecaster(state, land, new Set([country, ...foes]));
    const defenders = (round.unitsAt.get(beach) ?? []).map((id) => state.units[id]!).filter((u) => u && foes.has(u.owner));
    return defenders.length === 0 ? MILLI * MILLI : forecast(beach, units, defenders, true);
  };
  const armies = sortedIds(state.armies).map((id) => state.armies[id]!).filter((a) => a.owner === country);
  let running = 0;
  for (const army of armies) {
    if (!army.invasion) continue;
    let why = state.hour - army.invasion.since < force.giveUpDays * HOURS_PER_DAY ? '' : `not under way after ${force.giveUpDays} days`;
    const waiting = (state.landings ?? []).filter((l) => army.units.includes(l.unit));
    // Men on the beach fight it out. Before that, a beach reinforced past hope is not stormed.
    if (waiting.some((l) => l.storm !== undefined)) { running++; continue; }
    if (why === '' && rules.assault?.ai && waiting.length > 0) {
      // Judged with the whole army, as it will be when the last of it has reached port.
      const beaches = [...new Set(waiting.map((l) => l.target))].sort((a, b) => a - b), men = army.units.map((id) => state.units[id]!).filter(Boolean);
      const best = Math.max(...beaches.map((p, i) => oddsAt(p, men.filter((_, k) => k % beaches.length === i))));
      if (best < rules.assault.ai.giveUpOddsMilli) why = `the beach is held too strongly: odds ${best}`;
    }
    if (why === '') { running++; continue; }
    commands.push({ type: 'army.invade', country, army: army.id, target: 0 });
    if (noting()) note(state.hour, country, army.id, 'plan.invasionOff', { army: army.id, why });
  }
  if (running >= force.atOnce) return commands;
  const per = Math.max(1, rules.convoysPerLanding);
  const most = Math.min(force.maxUnits, Math.floor((own.convoys - convoysInLandings(state, land, country)) / per));
  const none = (why: string) => { if (noting()) note(state.hour, country, '', 'plan.crossing', { why }); return commands; };
  if (most < force.minUnits) return none(`too few free convoys for a landing force (${own.convoys})`);

  const held = round.held, side = friendsOf(state, country);
  // Every province of its side joined by land to ground that touches an enemy: whoever stands there can march to the war.
  const marching = floodFrom(land, (p) => side.has(held[p]!), (p) => land.neighbours[p]!.some((n) => foes.has(held[n]!)));
  const guards = new Set(portGuards(state, land, country, ownArmyOf(state, country), round).values());
  const sailing = new Set((state.landings ?? []).map((l) => l.unit));
  const fit = (id: string) => {
    const u = state.units[id];
    return u !== undefined && !guards.has(id) && !sailing.has(id) && side.has(held[u.province]!) && marching[u.province]! < 0 &&
      u.strengthMilli >= rules.ai!.minStrengthMilli && u.organisationMilli >= READY_ORGANISATION_MILLI;
  };
  const spare = spareFromHome(state, land, country, round);
  let army: ArmyState | undefined, units: string[] = [];
  for (const a of armies) {
    if (a.invasion) continue;
    const able = a.units.filter(fit);
    // Most of the army at least: one that has a front keeps it.
    if (able.length * 2 < a.units.length || able.length <= units.length) continue;
    army = a;
    units = able;
  }
  units = units.slice(0, Math.min(most, spare));
  if (!army || units.length < force.minUnits) return none(spare < force.minUnits ? 'the army is needed at home' : 'no army without a land front');

  const target = bestCoast(state, land, country, round, strategy, state.units[units[0]!]!.province, units.map((id) => state.units[id]!), oddsAt);
  if (!target) return none('no enemy coast thinly held and near enough for a landing force, nor a guarded one it could storm');
  const chosen = new Set(units);
  const rest = army.units.filter((u) => !chosen.has(u));
  if (rest.length > 0) commands.push({ type: 'army.release', country, units: rest });
  commands.push({ type: 'army.invade', country, army: army.id, target: target.province });
  // Should it fail, the same coast is left alone for a while.
  commands.push({ type: 'ai.cooldown', country, target: land.state[target.province]!, days: rules.seaPrepDays + offensiveOf(strategy).cooldownDays });
  if (noting()) note(state.hour, country, army.id, 'plan.invasion', { army: army.id, units: units.length, target: target.province, state: land.state[target.province] ?? '', enemy: held[target.province] ?? '', why: target.why });
  return commands;
}

/** Hops from the nearest province `start` accepts, over provinces `over` accepts; -1 where there is no way. */
function floodFrom(land: LandData, over: (p: ProvinceId) => boolean, start: (p: ProvinceId) => boolean): Int32Array {
  const hops = new Int32Array(land.neighbours.length).fill(-1);
  const queue: ProvinceId[] = [];
  for (let p = 1; p < land.neighbours.length; p++) if (land.neighbours[p] && over(p) && start(p)) { hops[p] = 0; queue.push(p); }
  for (let i = 0; i < queue.length; i++) {
    const at = queue[i]!;
    for (const n of land.neighbours[at]!) if (hops[n]! < 0 && over(n)) { hops[n] = hops[at]! + 1; queue.push(n); }
  }
  return hops;
}

/** Formations the country can send overseas: all of them, or those beyond its home guard while an enemy has a fleet that could land. */
function spareFromHome(state: GameState, land: LandData, country: CountryId, round: AiRound): number {
  const ship = land.rules.landings?.ship;
  const all = round.unitsOf.get(country) ?? [];
  if (!ship?.homeKeepMilli) return all.length;
  const ships = new Map<CountryId, number>();
  for (const id in state.fleets) {
    const f = state.fleets[id]!;
    if (!round.enemies.get(country)?.has(f.owner)) continue;
    let n = 0;
    for (const kind in f.ships) n += f.ships[kind]!;
    ships.set(f.owner, (ships.get(f.owner) ?? 0) + n);
  }
  if (![...ships.values()].some((n) => n >= (ship.threatShips ?? 1))) return all.length;
  let home = 0, away = 0;
  for (const id of all) {
    const p = state.units[id]!.province;
    if (round.held[p] === country && state.states[land.state[p]!]?.owner === country) home++;
    else away++;
  }
  // Those overseas already (at an ally's port, say) are free to go; of those at home, what the guard leaves.
  return away + Math.max(0, home - Math.ceil((all.length * ship.homeKeepMilli) / MILLI));
}

/** The enemy coast with the most points for a landing force that sails from `from`'s side of the water, and what the points were. */
function bestCoast(state: GameState, land: LandData, country: CountryId, round: AiRound, strategy: Strategy | undefined, from: ProvinceId, units: UnitState[], oddsAt: (beach: ProvinceId, units: UnitState[]) => number): { province: ProvinceId; why: string } | undefined {
  const rules = land.rules.landings!, force = rules.ai!.force!, assault = rules.assault, size = units.length;
  const held = round.held, foes = round.enemies.get(country)!, side = friendsOf(state, country);
  // Not on an enemy its strategy waits to strike; and of the rest, those it counts as foes before anyone a friend's war brought in.
  let fair = [...foes].filter((f) => state.countries[f] && !heldBack(state, strategy, f) && !forcesHeldBack(state, strategy, f)).sort();
  const named = fair.filter((f) => (strategy?.attitudes?.[f] ?? 0) < 0);
  if (named.length > 0) fair = named;
  if (fair.length === 0) return undefined;
  const target = new Set(fair);
  const guarded = (p: ProvinceId) => (round.unitsAt.get(p) ?? []).some((id) => foes.has(state.units[id]?.owner ?? ''));
  const ports = new Set(state.ports);
  // The ports the force could board in: those it can march to, or its own province.
  const near = floodFrom(land, (p) => side.has(held[p]!), (p) => p === from);
  const boarding = state.ports.filter((p) => near[p]! >= 0 && (land.seaOf[p] ?? 0) > 0).sort((a, b) => a - b);
  if (boarding.length === 0) return undefined;
  // One port for each sea is enough: the voyage is counted from zone to zone.
  const zones = new Map<number, ProvinceId>();
  for (const p of boarding) if (!zones.has(land.seaOf[p]!)) zones.set(land.seaOf[p]!, p);
  // The way inland: provinces from each coast to the capital of an enemy it means to beat, over anyone's ground in the war.
  const capitals = new Set(fair.map((f) => state.countries[f]!.capital).filter((c): c is number => c !== undefined && foes.has(held[c] ?? '')));
  const inland = floodFrom(land, (p) => foes.has(held[p]!) || side.has(held[p]!), (p) => capitals.has(p));
  const clear = new Map<number, boolean>();
  const seaClear = (sea: number) => {
    let ok = clear.get(sea);
    if (ok === undefined) clear.set(sea, (ok = hasNavalSuperiority(state, land, country, sea)));
    return ok;
  };
  const barred = new Map<string, boolean>();
  const closedTo = (a: number, b: number) => {
    const key = `${a}>${b}`;
    let shut = barred.get(key);
    if (shut === undefined) barred.set(key, (shut = closedStrait(state, land, country, a, b) !== undefined));
    return shut;
  };
  let best: { province: ProvinceId; points: number; way: boolean; why: string } | undefined;
  const toStorm: { province: ProvinceId; points: number; way: boolean; why: string; beaches: ProvinceId[] }[] = [];
  for (const foe of fair) for (const p of round.provincesOf.get(foe) ?? []) {
    const sea = land.seaOf[p] ?? 0;
    if (sea === 0 || coolingDown(state, country, land.state[p]!) || !seaClear(sea)) continue;
    const coast = land.neighbours[p]!.filter((n) => land.seaOf[n] === sea && foes.has(held[n]!));
    const closed = guarded(p) && coast.every(guarded);
    if (closed ? !assault?.ai || best !== undefined : guarded(p)) continue;
    const beaches = closed ? [] : [p, ...land.neighbours[p]!.filter((n) => land.seaOf[n] === sea && foes.has(held[n]!) && !guarded(n))].slice(0, 1 + rules.armyPlan!.spreadProvinces);
    if (!closed && beaches.length < force.minBeaches) continue;
    let km = -1;
    for (const port of zones.values()) { const d = sailKm(land, port, p); if (d >= 0 && !closedTo(land.seaOf[port]!, sea) && (km < 0 || d < km)) km = d; }
    if (km < 0) continue;
    const around = new Set<ProvinceId>([p]);
    for (let d = 0; d < 2; d++) for (const q of [...around]) for (const n of land.neighbours[q]!) around.add(n);
    let enemies = 0;
    for (const q of around) for (const id of round.unitsAt.get(q) ?? []) if (foes.has(state.units[id]?.owner ?? '')) enemies++;
    // Outnumbered on the beach from the first day, it would only be thrown back into the sea.
    if (enemies * MILLI > size * force.maxNearFoesMilli) continue;
    const port = [p, ...land.neighbours[p]!].some((q) => ports.has(q) && foes.has(held[q]!) && !guarded(q));
    const hops = inland[p]!, way = hops >= 0;
    const points = beaches.length * force.beachPoints + (port ? force.portPoints : 0) - enemies * force.nearFoePoints - (way ? hops * force.inlandHopPoints : 0) - Math.floor(km / Math.max(1, force.kmPerPoint));
    if (!closed && points < force.minPoints) continue;
    if (closed) {
      const harbour = [p, ...land.neighbours[p]!].some((q) => ports.has(q) && land.seaOf[q] === sea);
      toStorm.push({ province: p, points: points + (harbour ? force.portPoints : 0), way, beaches: beachesToStorm(assault!, p, coast, (q) => (round.unitsAt.get(q) ?? []).length, size), why: `to be stormed: ${enemies} enemy formations near, ${way ? `${hops} provinces to the enemy's capital` : 'no way to its capital'}, ${km} km by sea` });
      continue;
    }
    // A coast from which the enemy's capital can be reached comes before any island.
    if (best && (best.way !== way ? best.way : points < best.points || (points === best.points && p > best.province))) continue;
    best = { province: p, points, way, why: `${points} points: ${beaches.length} open beaches, ${port ? 'an open port at hand' : 'no open port'}, ${enemies} enemy formations near, ${way ? `${hops} provinces to the enemy's capital` : 'no way to its capital'}, ${km} km by sea` };
  }
  if (best || !assault?.ai) return best;
  // No open coast will do: the staff studies the most promising guarded ones, and takes the first it would win.
  toStorm.sort((a, b) => Number(b.way) - Number(a.way) || b.points - a.points || a.province - b.province);
  for (const c of toStorm.slice(0, assault.ai.coasts)) {
    const odds = Math.min(...c.beaches.map((beach, i) => oddsAt(beach, units.filter((_, k) => k % c.beaches.length === i))));
    if (odds < assault.ai.oddsMilli) continue;
    c.why += `, odds ${odds}`;
    return c;
  }
  return undefined;
}
