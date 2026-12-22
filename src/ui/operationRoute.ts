import { armyContacts, atWar, atWarAtAll, convoysInLandings, friendsOf, frontContacts, holders, reachOf, sailDays, sortedIds, type ArmyState, type Contact, type GameState, type LandData } from '../sim';

/**
 * Whether an army can get to the enemy its front faces, and what is in the way when it cannot. Works from the state
 * alone, the same way `runOperations` sends the army: on foot over its own side's ground, else by ship from port to port.
 */
export type Route =
  | { kind: 'land' }
  /** The army has to sail: from this port to that one, in so many days, with convoys for so many formations at once. */
  | { kind: 'sea'; from: number; to: number; days: number; atOnce: number }
  /** No ground of yours, your allies or subjects touches the enemy. */
  | { kind: 'noBorder' }
  /** The sector drawn has no border with the enemy, though the country has one elsewhere. */
  | { kind: 'sector' }
  /** There is a border, but no way to it by land and no port on one side of the water or the other. */
  | { kind: 'noWay' }
  /** There is a way by sea, but every convoy is taken or there are none. */
  | { kind: 'noConvoys' }
  | { kind: 'empty' };

/** What the map looks like to a country's armies: worked out once for all of them. */
export interface Theatre {
  held: string[];
  contacts: Contact[];
}

export function theatreOf(state: GameState, land: LandData, country: string): Theatre {
  const held = holders(state, land);
  return { held, contacts: armyContacts(state, land, held, country) };
}

export function operationRoute(state: GameState, land: LandData, army: ArmyState, theatre: Theatre = theatreOf(state, land, army.owner)): Route {
  if (army.units.length === 0) return { kind: 'empty' };
  const front = frontContacts(state, land, army, theatre.contacts);
  if (front.length === 0) return army.sector.length > 0 && frontContacts(state, land, { ...army, sector: [] }, theatre.contacts).length > 0 ? { kind: 'sector' } : { kind: 'noBorder' };
  const side = friendsOf(state, army.owner);
  const reach = reachOf(state, land, army, theatre.held, side);
  if (front.some((c) => reach[c.own])) return { kind: 'land' };
  // By ship: a port the army can walk to, and one from which the front can be walked to.
  const ship = land.rules.landings?.ship;
  if (!ship || !land.navy) return { kind: 'noWay' };
  const shore = new Uint8Array(land.neighbours.length);
  const queue: number[] = [];
  for (const c of front) if (!shore[c.own]) { shore[c.own] = 1; queue.push(c.own); }
  while (queue.length > 0) for (const n of land.neighbours[queue.pop()!]!) if (!shore[n] && side.has(theatre.held[n]!)) { shore[n] = 1; queue.push(n); }
  const ports = state.ports.filter((p) => (land.seaOf[p] ?? 0) > 0 && side.has(theatre.held[p]!));
  let best: { from: number; to: number; days: number } | undefined;
  for (const from of ports) {
    if (!reach[from]) continue;
    for (const to of ports) {
      if (!shore[to]) continue;
      const days = sailDays(land, from, to);
      if (days >= 0 && (!best || days < best.days)) best = { from, to, days };
    }
  }
  if (!best) return { kind: 'noWay' };
  const atOnce = Math.floor((state.countries[army.owner]!.convoys - convoysInLandings(state, land, army.owner)) / Math.max(1, ship.convoys));
  const under = (state.landings ?? []).some((l) => l.by === 'ship' && army.units.includes(l.unit));
  return atOnce <= 0 && !under ? { kind: 'noConvoys' } : { kind: 'sea', ...best, atOnce: Math.max(0, atOnce) };
}

/** Whether the front faces somebody the country is at war with: without a war an offensive attacks nobody. */
export const facingAtWar = (state: GameState, army: ArmyState): boolean => (army.enemy === '' ? atWarAtAll(state, army.owner) : atWar(state, army.owner, army.enemy));

/** The countries an army can be told to face: enemies in the war first, then neighbours at peace, each in ID order. */
export function frontChoices(state: GameState, contacts: readonly Contact[], country: string, current = ''): { enemies: string[]; neighbours: string[] } {
  const near = new Set(contacts.map((c) => c.enemy));
  if (current && state.countries[current]) near.add(current);
  const all = sortedIds(state.countries).filter((id) => near.has(id));
  return { enemies: all.filter((id) => atWar(state, country, id)), neighbours: all.filter((id) => !atWar(state, country, id)) };
}
