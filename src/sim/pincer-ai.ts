import { HOURS_PER_DAY } from './calendar';
import type { Command } from './commands';
import { friendsOf, type LandData } from './land';
import { note, noting } from './diary';
import type { ArmyState } from './operations';
import { bestRings, type Ring, type RingRules } from './pockets';
import { MILLI, type CountryId, type GameState } from './state';
import type { ProvinceId } from './world';

/** How the computer sends armies out in pairs to close rings (`offensive.pincers` in data/ai/default.json). */
export interface PincerHabit extends RingRules {
  /** The most pairs of armies at it at once on the main effort. A campaign plan may set its own (`pincers` in data/ai/campaigns.json). */
  most: number;
  /** Days a pair keeps at it before it is looked at afresh. */
  days: number;
  /** What a ring must catch, in thousandths of the formations on it and provinces of it. */
  minWorthMilli: number;
  /** The fewest formations an army needs to take part, and how many of them must stand at its shoulder already. */
  minUnits: number;
  minNear: number;
}

/** Enemy ground as `bestRings` reads it, for one country against some of its enemies. */
function ringsAgainst(state: GameState, land: LandData, enemies: ReadonlySet<CountryId>, held: readonly CountryId[], side: ReadonlySet<CountryId>, rule: RingRules): Ring[] {
  const foe = new Uint8Array(held.length);
  for (let p = 1; p < held.length; p++) if (enemies.has(held[p]!)) foe[p] = 1;
  const at = new Map<ProvinceId, number>();
  for (const id in state.units) {
    const u = state.units[id]!;
    if (enemies.has(u.owner)) at.set(u.province, (at.get(u.province) ?? 0) + 1);
  }
  const capitals = new Set<ProvinceId>();
  for (const e of enemies) capitals.add(state.countries[e]?.capital ?? 0);
  return bestRings(land, foe, at, (p) => side.has(held[p]!), capitals, rule);
}

/**
 * The computer's pincers on one theatre, once a day. The front is searched for the ring that
 * catches most for the least (`bestRings`), and the two armies with most formations at its two
 * shoulders are given a front there, the same meeting point behind the enemy, and the order to
 * go, as Guderian and Hoth met at Minsk. A pair whose meeting point falls goes on to what is left
 * of the ring; it goes back under the usual plan once the ring is closed (pockets are then cleared
 * by every army beside them), once the enemy has slipped out of it, or after `days`.
 * Returns the armies that have their orders for the day.
 */
export function planPincers(state: GameState, land: LandData, country: CountryId, mine: readonly ArmyState[], enemies: readonly CountryId[], faced: CountryId, held: readonly CountryId[], habit: PincerHabit, commands: Command[]): Set<string> {
  const busy = new Set<string>();
  const foes = new Set(enemies);
  const side = friendsOf(state, country);
  const rings = ringsAgainst(state, land, foes, held, side, habit);
  // Ground of the rings already being closed: no second pair for the same pocket.
  const taken = new Set<ProvinceId>();
  const claim = (r: Ring) => { for (const p of r.ring) taken.add(p); for (const p of r.inside) taken.add(p); };
  const clash = (r: Ring) => r.ring.some((p) => taken.has(p)) || r.inside.some((p) => taken.has(p));
  let pairs = 0;
  const go = (army: ArmyState) => { busy.add(army.id); if (!army.executing) commands.push({ type: 'army.execute', country, army: army.id, on: true }); };
  // Pairs already out.
  const loose: ArmyState[] = [];
  for (const army of mine) {
    if (army.pincer === undefined) { loose.push(army); continue; }
    if (busy.has(army.id)) continue;
    const partner = mine.find((a) => a.id === army.pincer);
    const day = Math.floor((state.hour - (army.pincerHour ?? state.hour)) / HOURS_PER_DAY);
    const about = army.target > 0 ? [army.target, ...land.neighbours[army.target]!] : [];
    const ring = rings.find((r) => !clash(r) && about.some((p) => r.ring.includes(p) || r.inside.includes(p)));
    if (!partner) { loose.push(army); continue; }
    // Still short of the meeting point, they go on to it, whatever the front looks like today.
    const open = foes.has(held[army.target]!);
    if ((!ring && !open) || day >= habit.days || pairs >= habit.most) {
      commands.push({ type: 'army.arrow', country, army: army.id, target: 0, style: 'broad' });
      if (noting()) note(state.hour, country, army.id, 'pincer.end', { with: partner.id, day, why: !ring && !open ? 'the ring is closed or empty' : 'it took too long' });
      busy.add(army.id);
      busy.add(partner.id);
      continue;
    }
    if (ring) claim(ring);
    for (const p of about) taken.add(p);
    pairs++;
    if (ring && !open) commands.push({ type: 'army.pincer', country, armies: [army.id, partner.id], target: ring.meet });
    go(army);
    go(partner);
  }
  for (const r of rings) {
    if (pairs >= habit.most) break;
    if (clash(r) || r.caught * MILLI < habit.minWorthMilli * (r.guards + r.ring.length)) continue;
    // The meeting point must be held by the enemy both armies face.
    if (faced !== '' && held[r.meet] !== faced) continue;
    // The two shoulders: ring provinces next to its own ground, each with the armies standing about there.
    const own = (p: ProvinceId) => land.neighbours[p]!.filter((n) => held[n] === country);
    const starts = r.ring.map((p) => ({ p, from: own(p) })).filter((s) => s.from.length > 0).map((s) => {
      const about = new Set<ProvinceId>(s.from);
      for (const q of s.from) for (const n of land.neighbours[q]!) if (held[n] === country) about.add(n);
      const near = loose.filter((a) => a.units.length >= habit.minUnits && !busy.has(a.id))
        .map((army) => ({ army, n: army.units.reduce((k, u) => k + (about.has(state.units[u]?.province ?? 0) ? 1 : 0), 0) }))
        .filter((x) => x.n >= habit.minNear)
        .sort((x, y) => y.n - x.n || (x.army.id < y.army.id ? -1 : 1));
      return { ...s, near };
    });
    let best: { a: ArmyState; b: ArmyState; left: ProvinceId[]; right: ProvinceId[] } | undefined, bestN = 0;
    for (let i = 0; i < starts.length; i++) for (let j = i; j < starts.length; j++) {
      const a = starts[i]!.near[0];
      const b = a && starts[j]!.near.find((x) => x.army.id !== a.army.id);
      if (!a || !b) continue;
      // Two shoulders are better than one, whoever stands there.
      const n = a.n + b.n + (i === j ? 0 : 1000);
      if (n > bestN) { bestN = n; best = { a: a.army, b: b.army, left: starts[i]!.from, right: starts[j]!.from }; }
    }
    if (!best) continue;
    const states = (from: readonly ProvinceId[]) => [...new Set(from.map((p) => land.state[p]!))].sort();
    claim(r);
    commands.push({ type: 'army.front', country, army: best.a.id, enemy: faced, sector: states(best.left) });
    commands.push({ type: 'army.front', country, army: best.b.id, enemy: faced, sector: states(best.right) });
    commands.push({ type: 'army.pincer', country, armies: [best.a.id, best.b.id], target: r.meet });
    go(best.a);
    go(best.b);
    if (noting()) for (const [x, y] of [[best.a, best.b], [best.b, best.a]] as const) note(state.hour, country, x.id, 'pincer.start', { with: y.id, target: r.meet, caught: r.caught, guards: r.guards, provinces: r.ring.length });
    pairs++;
  }
  return busy;
}
