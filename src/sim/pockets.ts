import { atWar, type LandData } from './land';
import type { CountryId, GameState } from './state';
import type { ProvinceId } from './world';

/** A drive into enemy ground and the enemy formations it would cut off from their capital. */
export interface Cut {
  /** The province the drive ends at. */
  to: ProvinceId;
  /** Provinces from the attacker's ground to `to`, both ends counted. */
  depth: number;
  /** The defender's formations left with no way overland to their capital once the drive is made. */
  formations: number;
  /** The provinces of the drive, the first one next to the attacker's ground. */
  drive: ProvinceId[];
  /** All the defender's formations. */
  of: number;
}

/** How many formations each country has in each province, for asking about several defenders at once. */
export function formationsAt(state: GameState): Map<CountryId, Map<ProvinceId, number>> {
  const out = new Map<CountryId, Map<ProvinceId, number>>();
  for (const id in state.units) {
    const u = state.units[id]!;
    let mine = out.get(u.owner);
    if (!mine) out.set(u.owner, (mine = new Map()));
    mine.set(u.province, (mine.get(u.province) ?? 0) + 1);
  }
  return out;
}

/**
 * The best pocket to be had: for each province the defender's side holds within `maxDepth` of
 * the attacker's ground, the shortest drive to it (the lowest IDs on the way); with the provinces
 * of that drive taken, how many of the defender's formations would be left with no way to their
 * capital over ground their side holds. The most cut off wins, then the shorter drive, then the
 * lower ID. Undefined when the defender has no capital it holds. `standing`: the defender's formations by
 * province (`formationsAt`), when the caller has them.
 */
export function bestCut(state: GameState, land: LandData, held: readonly (CountryId | undefined)[], attacker: CountryId, defender: CountryId, maxDepth: number, standing?: ReadonlyMap<ProvinceId, number>): Cut | undefined {
  const capital = state.countries[defender]?.capital ?? 0;
  if (capital === 0 || held[capital] !== defender) return undefined;
  const at = standing ?? formationsAt(state).get(defender) ?? new Map<ProvinceId, number>();
  let of = 0;
  for (const n of at.values()) of += n;
  if (of === 0) return undefined;
  // Which provinces an enemy holds, asked of each holder once.
  const hostile = new Map<CountryId | undefined, number>([[undefined, 0], ['', 0], [attacker, 0], [defender, 1]]);
  const foe = new Uint8Array(land.neighbours.length);
  for (let q = 1; q < foe.length; q++) {
    const h = held[q];
    let yes = hostile.get(h);
    if (yes === undefined) hostile.set(h, (yes = atWar(state, attacker, h!) ? 1 : 0));
    foe[q] = yes;
  }
  const enemy = (q: ProvinceId) => foe[q] === 1;
  const count = land.neighbours.length;
  const parent = new Int32Array(count).fill(-1);
  const depthOf = new Int32Array(count);
  const order: ProvinceId[] = [];
  let ring: ProvinceId[] = [];
  for (let q = 1; q < count; q++) if (enemy(q) && land.neighbours[q]!.some((n) => held[n] === attacker)) { parent[q] = 0; depthOf[q] = 1; ring.push(q); }
  for (let d = 1; ring.length > 0; d++) {
    order.push(...ring);
    if (d >= maxDepth) break;
    const next: ProvinceId[] = [];
    for (const q of ring) for (const n of land.neighbours[q]!) if (parent[n] === -1 && enemy(n)) { parent[n] = q; depthOf[n] = d + 1; next.push(n); }
    ring = next;
  }
  // Which of the enemy's ground is joined to its capital as things stand, and the formations that are not.
  const whole = new Uint8Array(count);
  const main = [capital];
  whole[capital] = 1;
  for (let i = 0; i < main.length; i++) for (const n of land.neighbours[main[i]!]!) if (whole[n] === 0 && foe[n] === 1) { whole[n] = 1; main.push(n); }
  let apart = 0;
  for (const [q, n] of at) if (whole[q] === 0 && foe[q] === 1) apart += n;
  const near = new Int32Array(count);
  let look = 0;
  /**
   * Whether the ground around a drive plainly stays joined without it: every enemy province beside
   * the drive reaches every other within two steps of it. Then the drive cuts nothing off, and the
   * long search over the whole country can be left out. (corridor: 1 on the drive.)
   */
  const staysJoined = (drive: readonly ProvinceId[], corridor: Uint8Array): boolean => {
    look += 2;
    const beside: ProvinceId[] = [];
    for (const q of drive) for (const n of land.neighbours[q]!) if (foe[n] === 1 && corridor[n] === 0 && near[n]! < look) { near[n] = look; beside.push(n); }
    if (beside.length <= 1) return true;
    const zone = [...beside];
    for (const q of beside) for (const n of land.neighbours[q]!) if (foe[n] === 1 && corridor[n] === 0 && near[n]! < look) { near[n] = look; zone.push(n); }
    // Marked look + 1 once reached.
    const walk = [beside[0]!];
    near[beside[0]!] = look + 1;
    for (let i = 0; i < walk.length; i++) for (const n of land.neighbours[walk[i]!]!) if (near[n] === look) { near[n] = look + 1; walk.push(n); }
    for (const q of beside) if (near[q] !== look + 1) return false;
    return true;
  };
  let best: Cut | undefined;
  const corridor = new Uint8Array(count);
  let joined = 0;
  for (const [q, n] of at) if (whole[q] === 1) joined += n;
  // The piece each province was reached by in the search under way (`stamp` says which search).
  const piece = new Int32Array(count), stamped = new Int32Array(count);
  let stamp = 0;
  /**
   * The formations with no way to their capital once the drive (marked in `corridor`) is taken: those
   * with none already, and those of every piece the drive leaves apart from the capital's. The pieces
   * are searched side by side from the drive outwards, one province each in turn, and joined where they
   * meet, so the search ends once every piece but one is known in full: it costs about the smaller
   * pieces and not the whole country.
   */
  const cutBy = (drive: readonly ProvinceId[]): number => {
    stamp++;
    let gone = apart, onDrive = 0;
    for (const q of drive) { const n = at.get(q) ?? 0; if (whole[q] === 0) gone -= n; else onDrive += n; }
    const already = gone;
    const parentOf: number[] = [], queues: ProvinceId[][] = [], next: number[] = [], men: number[] = [], home: boolean[] = [];
    const rootOf = (i: number) => { while (parentOf[i] !== i) i = parentOf[i]!; return i; };
    const reach = (q: ProvinceId, i: number) => { stamped[q] = stamp; piece[q] = i; queues[i]!.push(q); men[i]! += at.get(q) ?? 0; if (q === capital) home[i] = true; };
    for (const q of drive) for (const n of land.neighbours[q]!) if (whole[n] === 1 && corridor[n] === 0 && stamped[n] !== stamp) {
      const i = parentOf.length;
      parentOf.push(i); queues.push([]); next.push(0); men.push(0); home.push(false);
      reach(n, i);
    }
    let open = parentOf.map((_, i) => i);
    while (open.length > 1) {
      const still: number[] = [];
      for (const i of open) {
        if (parentOf[i] !== i) continue;
        const at = next[i]!, line = queues[i]!;
        if (at >= line.length) {
          // This piece is known in full. If the capital is in it, all the rest is cut off.
          if (home[i]) return already + joined - onDrive - men[i]!;
          gone += men[i]!;
          continue;
        }
        next[i] = at + 1;
        let me = i;
        for (const n of land.neighbours[line[at]!]!) {
          if (whole[n] === 0 || corridor[n] === 1) continue;
          if (stamped[n] !== stamp) { reach(n, me); continue; }
          const other = rootOf(piece[n]!);
          if (other === me) continue;
          // Two pieces meet: the one with less left to look at joins the other.
          const [into, from] = queues[me]!.length - next[me]! >= queues[other]!.length - next[other]! ? [me, other] : [other, me];
          for (let k = next[from]!; k < queues[from]!.length; k++) queues[into]!.push(queues[from]![k]!);
          parentOf[from] = into;
          men[into]! += men[from]!;
          home[into] ||= home[from]!;
          me = into;
        }
        still.push(me);
      }
      open = [...new Set(still.map(rootOf))].sort((a, b) => a - b);
    }
    return gone;
  };
  const drive: ProvinceId[] = [];
  for (const to of order.sort((a, b) => a - b)) {
    // A drive cuts ground in two only where it ends at the edge of the enemy's ground: at the sea, or against ground that is not his.
    if (to === capital || (land.seaOf[to]! === 0 && land.neighbours[to]!.every(enemy))) continue;
    // (Only the last drive's marks to wipe, not the whole map's.)
    for (const q of drive) corridor[q] = 0;
    let through = false;
    drive.length = 0;
    for (let q = to; q !== 0; q = parent[q]!) { corridor[q] = 1; drive.push(q); if (q === capital) through = true; }
    if (through) continue;
    if (staysJoined(drive, corridor)) {
      let cutOff = apart;
      for (const q of drive) if (whole[q] === 0) cutOff -= at.get(q) ?? 0;
      const d = depthOf[to]!;
      if (!best || cutOff > best.formations || (cutOff === best.formations && d < best.depth)) best = { to, depth: d, formations: cutOff, drive: [], of };
      continue;
    }
    const cutOff = cutBy(drive);
    const d = depthOf[to]!;
    if (!best || cutOff > best.formations || (cutOff === best.formations && d < best.depth)) best = { to, depth: d, formations: cutOff, drive: [], of };
  }
  if (best) for (let q = best.to; q !== 0; q = parent[q]!) best.drive.unshift(q);
  return best;
}

/** Enemy ground that two drives meeting behind it would close off, and what closing it takes. */
export interface Ring {
  /** The provinces still to take to close it, lowest ID first. */
  ring: ProvinceId[];
  /** The provinces closed off inside. */
  inside: ProvinceId[];
  /** Enemy formations inside, and on the ring. */
  caught: number;
  guards: number;
  /** Where the two drives meet: the ring province farthest from the attacker's ground (then the lowest ID). */
  meet: ProvinceId;
}

/** What makes a ring worth closing (`operations.encircle.ring` in data/rules/land.json). */
export interface RingRules {
  /** The most provinces the two drives may have to take. */
  maxProvinces: number;
  /** The fewest enemy formations inside worth the trouble. */
  minCaught: number;
  /** How far from the province in its middle the pocket may reach, in provinces. */
  maxRadius: number;
}

/**
 * The best rings to close on an open front: `bestCut` finds one drive that ends at the sea or an
 * edge, this finds two that meet. Every enemy province up to `maxRadius` steps from the attacker's
 * ground is tried as the middle of a pocket of each size; what would have to be taken is the
 * enemy's ground right round it. Ground that already bulges into the attacker's needs little, so
 * the front's own shape decides. Best first: the most caught for each formation and province in the
 * way. Rings may overlap: whoever closes several checks that (`planPincers`). `foe`: 1 on enemy ground; `at`: enemy formations by province.
 */
export function bestRings(land: LandData, foe: Uint8Array, at: ReadonlyMap<ProvinceId, number>, mine: (p: ProvinceId) => boolean, keep: ReadonlySet<ProvinceId>, rules: RingRules): Ring[] {
  const count = land.neighbours.length;
  // How far each enemy province is from the attacker's ground.
  const depth = new Int16Array(count);
  const near: ProvinceId[] = [];
  for (let p = 1; p < count; p++) if (foe[p] === 1 && land.neighbours[p]!.some(mine)) { depth[p] = 1; near.push(p); }
  const reach = rules.maxRadius * 2 + 1;
  for (let i = 0; i < near.length; i++) {
    const d = depth[near[i]!]!;
    if (d >= reach) break;
    for (const n of land.neighbours[near[i]!]!) if (foe[n] === 1 && depth[n] === 0) { depth[n] = d + 1; near.push(n); }
  }
  const found: (Ring & { score: number })[] = [];
  const mark = new Int32Array(count);
  let look = 0;
  for (const middle of near) {
    if (depth[middle]! > rules.maxRadius) continue;
    look++;
    const inside = [middle];
    mark[middle] = look;
    let from = 0, caught = at.get(middle) ?? 0, spoilt = keep.has(middle);
    for (let r = 0; r <= rules.maxRadius && !spoilt; r++) {
      if (r > 0) {
        const end = inside.length;
        for (; from < end; from++) for (const n of land.neighbours[inside[from]!]!) if (foe[n] === 1 && mark[n] !== look) {
          mark[n] = look;
          inside.push(n);
          caught += at.get(n) ?? 0;
          if (keep.has(n)) spoilt = true;
        }
        if (spoilt || inside.length === end) break;
      }
      if (caught < rules.minCaught) continue;
      const ring: ProvinceId[] = [];
      let guards = 0, open = true;
      for (const q of inside) for (const n of land.neighbours[q]!) if (foe[n] === 1 && mark[n] !== look && !ring.includes(n)) {
        ring.push(n);
        guards += at.get(n) ?? 0;
        if (depth[n] === 0) open = false;
      }
      if (!open || ring.length === 0 || ring.length > rules.maxProvinces) continue;
      // Both drives start from the attacker's ground: every province of the ring is reached along the ring.
      const got = ring.filter((q) => depth[q] === 1);
      for (let i = 0; i < got.length; i++) for (const n of land.neighbours[got[i]!]!) if (ring.includes(n) && !got.includes(n)) got.push(n);
      if (got.length < ring.length) continue;
      ring.sort((a, b) => a - b);
      let meet = ring[0]!;
      for (const q of ring) if (depth[q]! > depth[meet]!) meet = q;
      found.push({ ring, inside: [...inside], caught, guards, meet, score: Math.floor((caught * 1000) / (guards + ring.length)) });
    }
  }
  found.sort((a, b) => b.score - a.score || b.caught - a.caught || a.meet - b.meet || a.inside[0]! - b.inside[0]!);
  return found.map(({ score: _, ...r }) => r);
}
