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

/**
 * The best pocket to be had: for each province the defender's side holds within `maxDepth` of
 * the attacker's ground, the shortest drive to it (the lowest IDs on the way); with the provinces
 * of that drive taken, how many of the defender's formations would be left with no way to their
 * capital over ground their side holds. The most cut off wins, then the shorter drive, then the
 * lower ID. Undefined when the defender has no capital it holds.
 */
export function bestCut(state: GameState, land: LandData, held: readonly (CountryId | undefined)[], attacker: CountryId, defender: CountryId, maxDepth: number): Cut | undefined {
  const capital = state.countries[defender]?.capital ?? 0;
  if (capital === 0 || held[capital] !== defender) return undefined;
  const enemy = (q: ProvinceId) => { const h = held[q]; return h !== undefined && h !== '' && h !== attacker && (h === defender || atWar(state, attacker, h)); };
  const at = new Map<ProvinceId, number>();
  let of = 0;
  for (const u of Object.values(state.units)) if (u.owner === defender) { at.set(u.province, (at.get(u.province) ?? 0) + 1); of++; }
  if (of === 0) return undefined;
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
  let best: Cut | undefined;
  const seen = new Uint8Array(count);
  const corridor = new Uint8Array(count);
  const queue: ProvinceId[] = [];
  for (const to of order.sort((a, b) => a - b)) {
    if (to === capital) continue;
    corridor.fill(0);
    let through = false;
    for (let q = to; q !== 0; q = parent[q]!) { corridor[q] = 1; if (q === capital) through = true; }
    if (through) continue;
    seen.fill(0);
    queue.length = 0;
    queue.push(capital);
    seen[capital] = 1;
    for (let i = 0; i < queue.length; i++) for (const n of land.neighbours[queue[i]!]!) if (!seen[n] && !corridor[n] && enemy(n)) { seen[n] = 1; queue.push(n); }
    let cutOff = 0;
    for (const [q, n] of at) if (!seen[q] && !corridor[q] && enemy(q)) cutOff += n;
    const d = depthOf[to]!;
    if (!best || cutOff > best.formations || (cutOff === best.formations && d < best.depth)) best = { to, depth: d, formations: cutOff, drive: [], of };
  }
  if (best) for (let q = best.to; q !== 0; q = parent[q]!) best.drive.unshift(q);
  return best;
}
