import { armyOfUnits, sortedIds, type ArmyState, type GameState, type LandData } from '../sim';

/** Whether two armies face an enemy in common. */
const sameEnemy = (a: ArmyState, b: ArmyState) => a.enemy === '' || b.enemy === '' || a.enemy === b.enemy;

/** Steps over land from an army's formations to the nearest formation of another. */
function apart(state: GameState, land: LandData, from: ArmyState, to: ArmyState): number {
  const goal = new Set(to.units.map((u) => state.units[u]?.province ?? 0));
  const seen = new Set(from.units.map((u) => state.units[u]?.province ?? 0));
  let ring = [...seen];
  for (let d = 0; ring.length > 0; d++) {
    if (ring.some((p) => goal.has(p))) return d;
    const next: number[] = [];
    for (const p of ring) for (const n of land.neighbours[p] ?? []) if (!seen.has(n)) { seen.add(n); next.push(n); }
    ring = next;
  }
  return Number.MAX_SAFE_INTEGER;
}

/**
 * The armies that could close a pincer with this one, best first: when the formations picked on the
 * map belong to this army and one other, that other; then the nearest on the same enemy's front.
 */
export function pincerPartners(state: GameState, land: LandData, army: ArmyState, picked: readonly string[]): ArmyState[] {
  if (army.plan !== 'front' || army.units.length === 0) return [];
  const of = armyOfUnits(state);
  const chosen = new Set(picked.map((u) => of.get(u)?.id).filter((id): id is string => id !== undefined && id !== army.id));
  const wanted = chosen.size === 1 ? [...chosen][0] : undefined;
  return sortedIds(state.armies)
    .map((id) => state.armies[id]!)
    .filter((a) => a.id !== army.id && a.owner === army.owner && a.plan === 'front' && a.units.length > 0 && sameEnemy(army, a))
    .map((a) => ({ a, far: a.id === wanted ? -1 : apart(state, land, army, a) }))
    .sort((x, y) => x.far - y.far || (x.a.id < y.a.id ? -1 : 1))
    .map((x) => x.a);
}
