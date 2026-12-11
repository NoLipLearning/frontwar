import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  applyCommand,
  buildLandData,
  createInitialState,
  currentSeaBattles,
  dailyFits,
  dailyNavalMissions,
  dailyShipyards,
  fitGap,
  fleetAttack,
  fleetSize,
  hasNavalSuperiority,
  invasionSupportPower,
  openWar,
  planFleetOrders,
  radarZones,
  seaWeather,
  spottedZones,
  submarineHiddenMilli,
  validateCommand,
  type EconomyRules,
  type FleetState,
  type GameState,
  type LandRules,
  type NavyRules,
  type TerrainRules,
  type WorldMap,
} from '../src/sim';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const rules = read('data/rules/economy.json') as EconomyRules;
const navy = read('data/rules/navy.json') as NavyRules;
const world = read('public/map/world.json') as WorldMap;
const scenario = read('public/scenario/1936.json');
const land = buildLandData(world, read('data/rules/land.json') as LandRules, read('data/rules/terrain.json') as TerrainRules, navy);
const start = (seed = 3) => createInitialState({ seed, countries: scenario.countries, states: scenario.states, navalBases: scenario.navalBases, fleets: scenario.fleets });
const fleetsOf = (state: GameState, country: string) => Object.values(state.fleets).filter((f) => f.owner === country).sort((a, b) => (a.id < b.id ? -1 : 1));
const biggest = (state: GameState, country: string) => fleetsOf(state, country).sort((a, b) => fleetSize(b) - fleetSize(a) || (a.id < b.id ? -1 : 1))[0]!;
const run = (state: GameState, command: Parameters<typeof applyCommand>[1]) => applyCommand(state, command, rules, land);
const bonus = (state: GameState, country: string, key: string, value: number) => { state.countries[country]!.research!.bonus[key] = value; };

describe('battlecruisers', () => {
  it('are a capital ship class between heavy cruisers and battleships', () => {
    const bc = navy.classes.battlecruiser!, bb = navy.classes.battleship!, ca = navy.classes.heavy_cruiser!;
    expect(bc.role).toBe('capital');
    expect(bc.speedKmPerDay).toBeGreaterThan(bb.speedKmPerDay);
    expect(bc.attack).toBeGreaterThan(ca.attack);
    expect(bc.hull).toBeLessThan(bb.hull);
    const order = navy.battle.targetOrder;
    expect(order.indexOf('heavy_cruiser')).toBeLessThan(order.indexOf('battlecruiser'));
    expect(order.indexOf('battlecruiser')).toBeLessThan(order.indexOf('battleship'));
    expect(rules.trade!.ships.battlecruiser!.costMilli).toBeGreaterThan(0);
  });

  it('Britain starts 1936 with Hood, Renown and Repulse', () => {
    const state = start();
    const total = fleetsOf(state, 'GBR').reduce((n, f) => n + (f.ships.battlecruiser ?? 0), 0);
    expect(total).toBe(3);
  });
});

describe('refits', () => {
  it('ships keep the research they were built with until refitted', () => {
    const state = start();
    if (!state.countries.GBR!.research) state.countries.GBR!.research = { bonus: {} } as never;
    dailyFits(state, land);
    const fleet = biggest(state, 'GBR');
    const before = fleetAttack(navy, fleet, state);
    expect(fitGap(state, fleet)).toBe(0);
    // New guns researched: the old ships do not have them.
    bonus(state, 'GBR', 'navy.battleship.attack', (state.countries.GBR!.research!.bonus['navy.battleship.attack'] ?? 0) + 300);
    expect(fleetAttack(navy, fleet, state)).toBe(before);
    expect(fitGap(state, fleet)).toBe(300);
    // A refit at a big enough base brings them up to date through the ship queue.
    const result = run(state, { type: 'fleet.refit', country: 'GBR', fleet: fleet.id });
    expect(result).toEqual({ ok: true });
    expect(fleet.refitting).toBe(true);
    const item = state.countries.GBR!.shipQueue!.find((q) => q.kind === 'refit')!;
    expect(item.fleet).toBe(fleet.id);
    expect(item.costMilli).toBeGreaterThan(0);
    // It cannot sail meanwhile, nor be refitted twice.
    expect(validateCommand(state, { type: 'fleet.sail', country: 'GBR', fleet: fleet.id, path: [] }, rules, land).ok).toBe(false);
    expect(validateCommand(state, { type: 'fleet.refit', country: 'GBR', fleet: fleet.id }, rules, land).ok).toBe(false);
    for (let day = 0; day < 2000 && fleet.refitting; day++) dailyShipyards(state, rules, land);
    expect(fleet.refitting).toBeUndefined();
    expect(fitGap(state, fleet)).toBe(0);
    expect(fleetAttack(navy, fleet, state)).toBeGreaterThan(before);
  });

  it('refuses a refit when the ships are up to date or at sea', () => {
    const state = start();
    dailyFits(state, land);
    const fleet = biggest(state, 'GBR');
    expect(validateCommand(state, { type: 'fleet.refit', country: 'GBR', fleet: fleet.id }, rules, land).ok).toBe(false);
    bonus(state, 'GBR', 'navy.all.attack', 200);
    fleet.sea = land.seaOf[fleet.base]!;
    expect(validateCommand(state, { type: 'fleet.refit', country: 'GBR', fleet: fleet.id }, rules, land).ok).toBe(false);
  });

  it('cancelling a refit lets the fleet out of the yards', () => {
    const state = start();
    dailyFits(state, land);
    const fleet = biggest(state, 'GBR');
    bonus(state, 'GBR', 'navy.all.attack', 200);
    run(state, { type: 'fleet.refit', country: 'GBR', fleet: fleet.id });
    const index = state.countries.GBR!.shipQueue!.findIndex((q) => q.kind === 'refit');
    expect(run(state, { type: 'shipyard.cancel', country: 'GBR', index }).ok).toBe(true);
    expect(fleet.refitting).toBeUndefined();
  });

  it('merging fleets averages what their ships carry', () => {
    const state = start();
    dailyFits(state, land);
    const [a, b] = fleetsOf(state, 'GBR').filter((f) => f.ships.destroyer);
    const fa = a as FleetState, fb = b as FleetState;
    fb.base = fa.base;
    fa.fitted!.destroyer = 0; fb.fitted!.destroyer = 300;
    const na = fa.ships.destroyer!, nb = fb.ships.destroyer!;
    expect(run(state, { type: 'fleet.merge', country: 'GBR', fleet: fb.id, into: fa.id }).ok).toBe(true);
    expect(fa.fitted!.destroyer).toBe(Math.floor((300 * nb) / (na + nb)));
  });

  it('the computer refits its most outdated fleet in peace', () => {
    const state = start();
    dailyFits(state, land);
    bonus(state, 'GBR', 'navy.all.attack', 300);
    const orders = planFleetOrders(state, land, 'GBR');
    expect(orders.filter((c) => c.type === 'fleet.refit')).toHaveLength(1);
  });
});

describe('sea weather', () => {
  it('is worked out the same every time and changes with the place and season', () => {
    const state = start(7);
    const seen = new Set<string>();
    const north = world.seas.filter((s) => (s.lat ?? 0) > 5000).map((s) => s.id);
    let winterStorms = 0, summerStorms = 0;
    for (let day = 0; day < 365; day++) {
      state.hour = day * 24;
      for (const sea of north) {
        const w = seaWeather(state, land, sea);
        expect(seaWeather(state, land, sea)).toBe(w);
        seen.add(w);
        const month = Math.floor(day / 30.5) + 1;
        if (w === 'storm' && (month <= 2 || month === 12)) winterStorms++;
        if (w === 'storm' && month >= 6 && month <= 8) summerStorms++;
      }
    }
    expect(seen).toEqual(new Set(['calm', 'rough', 'storm']));
    expect(winterStorms).toBeGreaterThan(summerStorms * 2);
  });

  it('cuts ships’ gunnery in a storm and grounds carrier aircraft', () => {
    const state = start();
    const zone = world.seas.find((s) => (s.lat ?? 0) > 5000)!.id;
    // Find a stormy day in the zone.
    let hour = 0;
    while (seaWeather(state, land, zone) !== 'storm') { hour += 24; state.hour = hour; }
    openWar(state, 'GBR', 'DEU');
    const gb = biggest(state, 'GBR'), de = biggest(state, 'DEU');
    gb.sea = zone; de.sea = zone;
    const stormy = currentSeaBattles(state, land)[0]!;
    const calm = currentSeaBattles(state, { ...land, navy: { ...navy, weather: undefined } })[0]!;
    const side = (b: typeof stormy) => b.sides.find((s) => s.country === 'GBR')!;
    expect(side(stormy).hits).toBeLessThan(side(calm).hits);
    expect(side(stormy).airHits ?? 0).toBe(0);
  });
});

describe('invasion support', () => {
  it('sails to a landing zone in its area and counts double for naval superiority', () => {
    const state = start();
    openWar(state, 'GBR', 'FRA');
    const fleet = biggest(state, 'GBR');
    const zone = land.seaOf[fleet.base]!;
    // A French coast on the same sea, with a British landing on the way.
    const target = world.provinces.find((p) => p.sea === zone && scenario.states.find((s: { id: string }) => s.id === p.state)?.owner === 'FRA')
      ?? world.provinces.find((p) => p.sea === zone && p.state !== land.state[fleet.base])!;
    state.units.U1 = { id: 'U1', owner: 'GBR', formation: 'infantry', province: fleet.base, path: [], progressMilli: 0, strengthMilli: 1000, organisationMilli: 1000, lastCombatHour: -1, experienceMilli: 0 } as never;
    state.landings = [{ unit: 'U1', target: target.id, readyHour: state.hour + 24 * 30, by: 'sea' }];
    expect(run(state, { type: 'fleet.mission', country: 'GBR', fleet: fleet.id, mission: 'invasion', area: [zone] }).ok).toBe(true);
    dailyNavalMissions(state, land);
    expect(fleet.sea).toBe(zone);
    expect(invasionSupportPower(state, land, 'GBR', zone)).toBeGreaterThan(0);
    // A French fleet a little stronger than the British one alone is outmatched by it under cover.
    const fr = biggest(state, 'FRA');
    fr.sea = zone;
    fr.ships = { battleship: Math.ceil(fleetAttack(navy, fleet) / navy.classes.battleship!.attack) };
    expect(hasNavalSuperiority(state, land, 'GBR', zone)).toBe(true);
    fleet.mission = 'none';
    expect(hasNavalSuperiority(state, land, 'GBR', zone)).toBe(false);
  });
});

describe('coastal radar', () => {
  it('spots enemy fleets off the coast and helps find submarines', () => {
    const state = start();
    openWar(state, 'GBR', 'DEU');
    const coastal = Object.keys(land.stateSeas).sort().find((id) => state.states[id]?.owner === 'GBR')!;
    const zone = land.stateSeas[coastal]![0]!;
    expect(spottedZones(state, land, 'GBR').has(zone)).toBe(false);
    const de = biggest(state, 'DEU');
    de.ships = { submarine: 5 }; de.sea = zone;
    const hiddenBefore = submarineHiddenMilli(state, land, zone, [de], ['GBR']);
    for (const id of Object.keys(state.states)) state.states[id]!.radar = 0;
    state.states[coastal]!.radar = 2;
    expect(radarZones(state, land, 'GBR').get(zone)).toBe(2);
    expect(spottedZones(state, land, 'GBR').has(zone)).toBe(true);
    expect(submarineHiddenMilli(state, land, zone, [de], ['GBR'])).toBe(Math.max(0, hiddenBefore - 2 * navy.missions!.radarDetectionPerLevelMilli!));
  });
});
