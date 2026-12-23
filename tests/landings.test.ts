import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  GameSession,
  newWing,
  hasNavalSuperiority,
  airShareOver,
  buildLandData,
  controllerOf,
  createInitialState,
  newFleet,
  planDropOrders,
  planGuardOrders,
  planLandingOrders,
  portGuards,
  withinKm,
  type AirRules,
  type EconomyRules,
  type LandRules,
  type NavyRules,
  type TerrainRules,
  type UnitState,
  type WorldMap,
} from '../src/sim';
import { look, messagesSince } from '../src/ui/messageLog';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const rules = read('data/rules/economy.json') as EconomyRules;
const world = read('public/map/world.json') as WorldMap;
const scenario = read('public/scenario/1936.json');
const land = buildLandData(world, read('data/rules/land.json') as LandRules, read('data/rules/terrain.json') as TerrainRules, read('data/rules/navy.json') as NavyRules, read('data/rules/air.json') as AirRules);
const PREP = land.rules.landings!.seaPrepDays;
const ownerOf = (province: number) => scenario.states.find((x: { id: string }) => x.id === land.state[province]).owner as string;

/** A British port and a French coast province in the same or a neighbouring sea zone, with France unfortified there. */
const crossing = () => {
  const ports: number[] = [...new Set<number>([...scenario.ports.map((p: { province: number }) => p.province), ...scenario.navalBases.map((b: { province: number }) => b.province)])];
  const british = ports.filter((p) => ownerOf(p) === 'GBR').sort((a, b) => a - b);
  for (const p of world.provinces) {
    if (ownerOf(p.id) !== 'FRA' || !land.seaOf[p.id]) continue;
    const from = british.find((b) => withinKm(land, land.state[b]!, land.state[p.id]!, 300));
    if (from) return { from, target: p.id };
  }
  throw new Error('no crossing');
};

const setup = (formation: string, province: number) => {
  const state = createInitialState({
    seed: 3,
    countries: scenario.countries,
    states: scenario.states.map((s: { forts?: number }) => ({ ...s, forts: 0 })),
    units: [{ owner: 'GBR', formation, province }],
    navalBases: scenario.navalBases,
    ports: scenario.ports,
  });
  const session = new GameSession(state, rules, land);
  session.issue({ type: 'diplomacy.declareWar', country: 'GBR', target: 'FRA' });
  return { state, session, unit: Object.values(state.units)[0] as UnitState };
};

describe('landings', () => {
  it('lands from the sea on an empty enemy coast after the preparation time', () => {
    const { from, target } = crossing();
    const { state, session, unit } = setup('infantry', from);
    const convoys = state.countries.GBR!.convoys;
    expect(convoys).toBeGreaterThanOrEqual(10);
    const result = session.issue({ type: 'unit.land', country: 'GBR', unit: unit.id, target, by: 'sea' });
    expect(result).toEqual({ ok: true });
    expect(state.landings).toHaveLength(1);
    // Moving is refused while the landing is being prepared.
    expect(session.issue({ type: 'unit.move', country: 'GBR', unit: unit.id, path: [land.neighbours[from]![0]!] }).ok).toBe(false);
    session.advance(24 * (PREP - 1));
    expect(unit.province).toBe(from);
    session.advance(24 + 1);
    expect(unit.province).toBe(target);
    expect(controllerOf(state, land, target)).toBe('GBR');
    expect(unit.organisationMilli).toBeLessThanOrEqual(300);
    expect(state.landings).toBeUndefined();
  });

  it('is beaten back when enemy warships outgun its own off the coast', () => {
    const { from, target } = crossing();
    const { state, session, unit } = setup('infantry', from);
    const french = Object.keys(state.navalBases).map(Number).find((b) => ownerOf(b) === 'FRA')!;
    state.fleets['F-test'] = { ...newFleet('F-test', 'FRA', french, { battleship: 4 }), sea: land.seaOf[target]! };
    session.issue({ type: 'unit.land', country: 'GBR', unit: unit.id, target, by: 'sea' });
    const before = unit.strengthMilli;
    session.advance(24 * PREP + 1);
    expect(unit.province).toBe(from);
    expect(unit.strengthMilli).toBeLessThan(before);
    expect(controllerOf(state, land, target)).toBe('FRA');
  });

  it('reports a landing that failed, once, and the army gives the plan up', () => {
    const { from, target } = crossing();
    const { state, session, unit } = setup('infantry', from);
    const french = Object.keys(state.navalBases).map(Number).find((b) => ownerOf(b) === 'FRA')!;
    state.fleets['F-test'] = { ...newFleet('F-test', 'FRA', french, { battleship: 4 }), sea: land.seaOf[target]! };
    expect(session.issue({ type: 'army.create', country: 'GBR', units: [unit.id] })).toEqual({ ok: true });
    const army = Object.values(state.armies)[0]!;
    expect(session.issue({ type: 'army.invade', country: 'GBR', army: army.id, target })).toEqual({ ok: true });
    let seen = look(state, 'GBR');
    const told: string[] = [];
    for (let day = 0; day < PREP + 15; day++) {
      session.advance(24);
      told.push(...messagesSince(seen, state, 'GBR', () => '').filter((m) => m.province === target).map((m) => m.text));
      seen = look(state, 'GBR');
    }
    expect(state.landingNews).toHaveLength(1);
    expect(state.landingNews![0]).toMatchObject({ country: 'GBR', unit: unit.id, target, outcome: 'beatenBack' });
    expect(told).toHaveLength(1);
    expect(told[0]).toContain('beaten back');
    expect(army.invasion).toBeUndefined();
    expect(state.landings).toBeUndefined();
  });

  it('takes a month to prepare', () => {
    expect(land.rules.landings!.seaPrepDays).toBe(30);
  });

  it('needs naval superiority off the coast: equal fleets are not enough, one and a half times are', () => {
    const { from, target } = crossing();
    const sea = land.seaOf[target]!;
    const french = (n: number) => {
      const { state, session, unit } = setup('infantry', from);
      const base = Object.keys(state.navalBases).map(Number).find((b) => ownerOf(b) === 'FRA')!;
      const british = Object.keys(state.navalBases).map(Number).find((b) => ownerOf(b) === 'GBR')!;
      state.fleets['F-fra'] = { ...newFleet('F-fra', 'FRA', base, { battleship: 4 }), sea };
      state.fleets['F-gbr'] = { ...newFleet('F-gbr', 'GBR', british, { battleship: n }), sea };
      expect(session.issue({ type: 'unit.land', country: 'GBR', unit: unit.id, target, by: 'sea' })).toEqual({ ok: true });
      return { state, unit };
    };
    const equal = french(4);
    expect(hasNavalSuperiority(equal.state, land, 'GBR', sea)).toBe(false);
    const short = french(5);
    expect(hasNavalSuperiority(short.state, land, 'GBR', sea)).toBe(false);
    const enough = french(6);
    expect(hasNavalSuperiority(enough.state, land, 'GBR', sea)).toBe(true);
    // The enemy has none there at all: nothing to hold.
    delete enough.state.fleets['F-fra'];
    expect(hasNavalSuperiority(enough.state, land, 'GBR', sea)).toBe(true);
  });

  it('is beaten back at equal strength, and goes in at one and a half times', () => {
    const { from, target } = crossing();
    const run = (n: number) => {
      const { state, session, unit } = setup('infantry', from);
      const base = Object.keys(state.navalBases).map(Number).find((b) => ownerOf(b) === 'FRA')!;
      const british = Object.keys(state.navalBases).map(Number).find((b) => ownerOf(b) === 'GBR')!;
      const sea = land.seaOf[target]!;
      session.issue({ type: 'unit.land', country: 'GBR', unit: unit.id, target, by: 'sea' });
      session.advance(24 * PREP);
      // The fleets sail into the zone on the last day, before the landing goes in.
      state.fleets['F-fra'] = { ...newFleet('F-fra', 'FRA', base, { battleship: 4 }), sea };
      state.fleets['F-gbr'] = { ...newFleet('F-gbr', 'GBR', british, { battleship: n }), sea };
      session.advance(1);
      return unit;
    };
    expect(run(4).province).toBe(from);
    expect(run(5).province).toBe(from);
    expect(run(6).province).not.toBe(from);
  });

  it('drops paratroopers from an airfield within range, and only paratroopers', () => {
    const { from, target } = crossing();
    const { state, session, unit } = setup('paratroopers', from);
    expect(session.issue({ type: 'unit.land', country: 'GBR', unit: unit.id, target, by: 'air' }).ok).toBe(false);
    state.airfields[land.state[from]!] = 1;
    expect(session.issue({ type: 'unit.land', country: 'GBR', unit: unit.id, target, by: 'air' })).toEqual({ ok: true });
    session.advance(24 * 3 + 1);
    expect(unit.province).toBe(target);
    // Paratroopers come down at 40% organisation, men landing from the sea at 30%.
    expect(unit.organisationMilli).toBe(400);
    // Ordinary infantry cannot jump.
    const other = setup('infantry', from);
    other.state.airfields[land.state[from]!] = 1;
    expect(other.session.issue({ type: 'unit.land', country: 'GBR', unit: other.unit.id, target, by: 'air' }).ok).toBe(false);
  });

  it('needs half the air attack over the target, when ordered and again when they jump', () => {
    const { from, target } = crossing();
    const { state, session, unit } = setup('paratroopers', from);
    const here = land.state[from]!, there = land.state[target]!;
    state.airfields[here] = 1;
    state.airfields[there] = 1;
    const wing = (id: string, owner: string, base: string, planes: number, mission: 'superiority' | 'rest' = 'superiority') => {
      state.wings[id] = { ...newWing(id, owner, 'fighter', planes, base), mission, target: mission === 'rest' ? '' : there };
    };
    // 100 French fighters hold the sky over the target: the jump is refused.
    wing('W-fra', 'FRA', there, 100);
    expect(airShareOver(state, land, 'GBR', there)).toBe(0);
    const refused = session.issue({ type: 'unit.land', country: 'GBR', unit: unit.id, target, by: 'air' });
    expect(refused.ok).toBe(false);
    // 100 British fighters over it make it even: half the air is enough.
    wing('W-gbr', 'GBR', here, 100);
    expect(airShareOver(state, land, 'GBR', there)).toBe(500);
    expect(session.issue({ type: 'unit.land', country: 'GBR', unit: unit.id, target, by: 'air' })).toEqual({ ok: true });
    // The French get reinforcements while the paratroopers wait: the jump is called off and hurts them.
    state.wings['W-fra']!.planes = 400;
    const before = unit.strengthMilli;
    session.advance(24 * 3 + 1);
    expect(unit.province).toBe(from);
    expect(unit.strengthMilli).toBeLessThan(before);
    expect(state.landings).toBeUndefined();
  });

  it('cancels and frees the transports', () => {
    const { from, target } = crossing();
    const { state, session, unit } = setup('infantry', from);
    session.issue({ type: 'unit.land', country: 'GBR', unit: unit.id, target, by: 'sea' });
    expect(session.issue({ type: 'unit.cancelLanding', country: 'GBR', unit: unit.id })).toEqual({ ok: true });
    expect(state.landings).toBeUndefined();
    session.advance(24 * (PREP + 1));
    expect(unit.province).toBe(from);
  });
});

describe('coastal forts', () => {
  it('leave troops landing from the sea more disorganised', () => {
    const { from, target } = crossing();
    const { state, session, unit } = setup('infantry', from);
    state.states[land.state[target]!]!.coastalForts = 3;
    session.issue({ type: 'unit.land', country: 'GBR', unit: unit.id, target, by: 'sea' });
    session.advance(24 * PREP + 1);
    expect(unit.province).toBe(target);
    const rules = land.rules.landings!;
    expect(unit.organisationMilli).toBeLessThanOrEqual(rules.arriveOrgMilli - 3 * rules.orgLossPerFortMilli);
  });
});

describe('the computer and the sea', () => {
  /** Britain at war with France, with one British formation standing where given. */
  const britain = (province: number) => setup('infantry', province);
  const britishPort = (state: { ports: number[] }) => [...state.ports].sort((a, b) => a - b).find((p) => ownerOf(p) === 'GBR' && ownerOf(land.neighbours[p]![0]!) === 'GBR')!;

  it('sends an idle formation at a port to the nearest enemy port nobody defends, where no enemy fleet is stronger', () => {
    const probe = britain(1);
    const port = britishPort(probe.state);
    const { state, unit } = britain(port);
    const orders = planLandingOrders(state, land, 'GBR');
    expect(orders).toHaveLength(2);
    const order = orders[0] as { type: string; unit: string; target: number; by: string };
    expect(order).toMatchObject({ type: 'unit.land', unit: unit.id, by: 'sea' });
    // With it, a wait on that coast, so a landing beaten back there is not tried again at once.
    expect(orders[1]).toEqual({ type: 'ai.cooldown', country: 'GBR', target: land.state[order.target], days: land.rules.landings!.seaPrepDays + 30 });
    expect(state.ports).toContain(order.target);
    expect(state.countries[ownerOf(order.target)]!.overlord || ownerOf(order.target)).toBe('FRA');
    // With defenders in that port it picks another; with a stronger enemy fleet offshore it stays away from that sea.
    state.units['X1'] = { ...unit, id: 'X1', owner: 'FRA', province: order.target };
    const second = planLandingOrders(state, land, 'GBR')[0] as { target: number };
    expect(second.target).not.toBe(order.target);
    const french = Object.keys(state.navalBases).map(Number).find((b) => ownerOf(b) === 'FRA')!;
    state.fleets['F-test'] = { ...newFleet('F-test', 'FRA', french, { battleship: 4 }), sea: land.seaOf[second.target]! };
    const third = planLandingOrders(state, land, 'GBR')[0] as { target: number } | undefined;
    if (third) expect(land.seaOf[third.target]).not.toBe(land.seaOf[second.target]);
    // No free convoys, no landing.
    state.countries.GBR!.convoys = 0;
    expect(planLandingOrders(state, land, 'GBR')).toEqual([]);
  });

  it('keeps a guard in its home ports, out of its armies and its landings', () => {
    const probe = britain(1);
    const port = britishPort(probe.state);
    const inland = land.neighbours[port]!.find((n) => ownerOf(n) === 'GBR' && !probe.state.ports.includes(n))!;
    const state = createInitialState({
      seed: 3,
      countries: scenario.countries,
      states: scenario.states,
      units: Array.from({ length: 6 }, () => ({ owner: 'GBR', formation: 'infantry', province: inland })),
      navalBases: scenario.navalBases,
      ports: scenario.ports,
    });
    const session = new GameSession(state, rules, land);
    // Six formations: a fifth of them, one, goes to guard a port.
    const orders = planGuardOrders(state, land, 'GBR');
    expect(orders).toHaveLength(1);
    expect(orders[0]).toMatchObject({ type: 'unit.move', country: 'GBR' });
    for (const order of orders) expect(session.issue(order)).toEqual({ ok: true });
    session.advance(24 * 30);
    const guards = portGuards(state, land, 'GBR');
    expect(guards.size).toBe(1);
    const [guarded, guard] = [...guards.entries()][0]!;
    expect(state.units[guard]!.province).toBe(guarded);
    expect(planGuardOrders(state, land, 'GBR')).toEqual([]);
    // At war the guard is not sent across the sea, though it stands in a port.
    session.issue({ type: 'diplomacy.declareWar', country: 'GBR', target: 'FRA' });
    session.advance(1);
    expect(planLandingOrders(state, land, 'GBR').some((c) => 'unit' in c && c.unit === guard)).toBe(false);
  });

  describe('guards its capital first', () => {
    // Tokyo stands on Honshu with the ports of Osaka and its neighbours; 1657 is another island of the same state, with no way over land.
    const TOKYO = 1658, OSAKA = 1651, ISLAND = 1657;
    const japan = (provinces: number[]) => createInitialState({
      seed: 3,
      countries: scenario.countries,
      states: scenario.states,
      units: provinces.map((province) => ({ owner: 'JPN', formation: 'infantry', province })),
      navalBases: scenario.navalBases,
      ports: scenario.ports,
    });
    const toTokyo = (state: ReturnType<typeof japan>) => planGuardOrders(state, land, 'JPN').filter((c) => c.type === 'unit.move' && c.path[c.path.length - 1] === TOKYO);

    it('with a formation that can walk there, however many stand nearer on other islands', () => {
      const state = japan([ISLAND, ISLAND, ISLAND, ISLAND, OSAKA]);
      expect(state.countries.JPN!.capital).toBe(TOKYO);
      expect(toTokyo(state)).toHaveLength(1);
    });

    it('with the guard of a lesser port when nobody else can walk there', () => {
      const state = japan([OSAKA, ...Array.from({ length: 19 }, () => ISLAND)]);
      expect([...portGuards(state, land, 'JPN').keys()]).toContain(OSAKA);
      expect(toTokyo(state)).toHaveLength(1);
      // And it stays: the next look does not send it back to the lesser port.
      const session = new GameSession(state, rules, land);
      for (const order of planGuardOrders(state, land, 'JPN')) expect(session.issue(order)).toEqual({ ok: true });
      session.advance(24 * 20);
      expect(portGuards(state, land, 'JPN').has(TOKYO)).toBe(true);
      expect(planGuardOrders(state, land, 'JPN')).toEqual([]);
    });
  });

  it('marches an idle formation inland to a port first, and lands in a game it plays', () => {
    const probe = britain(1);
    const port = britishPort(probe.state);
    const inland = land.neighbours[port]!.find((n) => ownerOf(n) === 'GBR' && !probe.state.ports.includes(n))!;
    const { state, session, unit } = britain(inland);
    const march = planLandingOrders(state, land, 'GBR');
    expect(march).toHaveLength(1);
    expect(march[0]).toMatchObject({ type: 'unit.move', unit: unit.id });
    session.aiCountries = ['GBR'];
    session.advance(24 * 60);
    expect(ownerOf(unit.province)).not.toBe('GBR');
    expect(controllerOf(state, land, unit.province)).toBe('GBR');
  });
});

describe('the computer drops paratroopers', () => {
  it('drops them from an airfield on an empty enemy province behind a held one', () => {
    // A German province on the Polish border, the Polish province over it, and an empty Polish province behind that.
    let ours = 0, line = 0, behind = 0;
    for (const p of world.provinces) {
      if (ownerOf(p.id) !== 'DEU') continue;
      for (const n of land.neighbours[p.id]!) {
        if (ownerOf(n) !== 'POL') continue;
        const back = land.neighbours[n]!.find((m) => ownerOf(m) === 'POL' && !land.neighbours[m]!.some((k) => ownerOf(k) === 'DEU'));
        if (back) { ours = p.id; line = n; behind = back; break; }
      }
      if (ours) break;
    }
    expect(ours).toBeGreaterThan(0);
    const state = createInitialState({
      seed: 3,
      countries: scenario.countries,
      states: scenario.states.map((s: { forts?: number }) => ({ ...s, forts: 0 })),
      units: [{ owner: 'DEU', formation: 'paratroopers', province: ours }, { owner: 'POL', formation: 'infantry', province: line }],
      navalBases: scenario.navalBases,
      ports: scenario.ports,
    });
    const session = new GameSession(state, rules, land);
    expect(planDropOrders(state, land, 'DEU')).toEqual([]);
    session.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'POL' });
    // No airfield where they stand: no jump.
    delete state.airfields[land.state[ours]!];
    expect(planDropOrders(state, land, 'DEU')).toEqual([]);
    state.airfields[land.state[ours]!] = 1;
    const orders = planDropOrders(state, land, 'DEU');
    expect(orders).toHaveLength(1);
    const order = orders[0]!;
    expect(order.type === 'unit.land' && order.by === 'air').toBe(true);
    if (order.type !== 'unit.land') return;
    // Behind the Polish line, next to the defended province, and empty.
    expect(land.neighbours[order.target]!.includes(line)).toBe(true);
    expect(land.neighbours[order.target]!.some((k) => ownerOf(k) === 'DEU')).toBe(false);
    expect(session.issue(order).ok).toBe(true);
    // Already preparing: nothing more for that formation.
    expect(planDropOrders(state, land, 'DEU')).toEqual([]);
  });
});

