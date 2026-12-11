import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  GameSession,
  STATE_VERSION,
  buildLandData,
  type LandData,
  createInitialState,
  fingerprint,
  currentSeaBattles,
  findSeaPath,
  fleetAttack,
  fleetCount,
  fleetDry,
  fleetFuel,
  fleetSea,
  fleetSize,
  fleetSpeed,
  hoursToPort,
  sailHoursMilli,
  validateWorld,
  loadGame,
  planFleetOrders,
  saveGame,
  shipTotals,
  type EconomyRules,
  type LandRules,
  type NavyRules,
  type TerrainRules,
  type WorldMap,
} from '../src/sim';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const rules = read('data/rules/economy.json') as EconomyRules;
const navyRules = read('data/rules/navy.json') as NavyRules;
const world = read('public/map/world.json') as WorldMap;
const scenario = read('public/scenario/1936.json');
const land = buildLandData(world, read('data/rules/land.json') as LandRules, read('data/rules/terrain.json') as TerrainRules, navyRules);
const start = () => createInitialState({ seed: 2, countries: scenario.countries, states: scenario.states, navalBases: scenario.navalBases, fleets: scenario.fleets });

/** Ships built in the historical file, with unsplit cruisers added to the two cruiser classes together. */
const builtInFile = (country: string) => {
  const rows = readFileSync('data/history/navy_1936.csv', 'utf8').trim().split('\n').slice(1).map((line) => line.split(','));
  let total = 0;
  for (const [id, , built] of rows) if (id === country) total += Number(built) || 0;
  return total;
};

describe('the 1936 navies', () => {
  it('start with every built ship in the historical file', () => {
    const state = start();
    for (const country of ['GBR', 'FRA', 'JPN', 'USA', 'SUN', 'DEU', 'ITA']) {
      const totals = shipTotals(state, country);
      expect(Object.values(totals).reduce((a, b) => a + b, 0), country).toBe(builtInFile(country));
      for (const kind of Object.keys(totals)) expect(navyRules.classes[kind], kind).toBeDefined();
      expect(fleetCount(state, country)).toBeLessThanOrEqual(navyRules.maxFleetsPerCountry);
    }
    expect(shipTotals(state, 'GBR').battleship).toBe(12);
    expect(shipTotals(state, 'GBR').battlecruiser).toBe(3);
    expect(shipTotals(state, 'DEU').submarine).toBe(20);
  });

  it('lie at naval bases on the coast of their own country', () => {
    const state = start();
    const coastal = new Set(world.provinces.filter((p) => p.coastal).map((p) => p.id));
    expect(scenario.navalBases.length).toBeGreaterThan(60);
    for (const base of scenario.navalBases) expect(coastal.has(base.province), base.name).toBe(true);
    for (const fleet of Object.values(state.fleets)) {
      expect(state.navalBases[fleet.base]).toBeGreaterThan(0);
      expect(state.states[land.state[fleet.base]!]!.owner).toBe(fleet.owner);
    }
  });

  it('come with merchant convoys in proportion to real tonnage', () => {
    const state = start();
    expect(state.countries.GBR!.convoys).toBe(Math.round(17285459 / 25000));
    expect(state.countries.GBR!.convoys).toBeGreaterThan(state.countries.USA!.convoys);
    expect(state.countries.NOR!.convoys).toBeGreaterThan(state.countries.DEU!.convoys);
    expect(state.countries.CHE!.convoys).toBe(0);
  });
});

describe('fleets', () => {
  it('can be sent to another base their country holds, and nowhere else', () => {
    const state = start();
    const session = new GameSession(state, rules, land);
    const mine = Object.values(state.fleets).filter((f) => f.owner === 'DEU');
    const first = mine[0];
    // A base on another sea, so that there is a voyage to make.
    const second = mine.find((f) => land.seaOf[f.base] !== land.seaOf[first!.base]);
    const french = Object.values(state.fleets).find((f) => f.owner === 'FRA')!;
    expect(session.issue({ type: 'fleet.rebase', country: 'DEU', fleet: first!.id, base: french.base }).ok).toBe(false);
    expect(session.issue({ type: 'fleet.rebase', country: 'DEU', fleet: first!.id, base: first!.base }).ok).toBe(false);
    expect(session.issue({ type: 'fleet.rebase', country: 'FRA', fleet: first!.id, base: second!.base }).ok).toBe(false);
    expect(session.issue({ type: 'fleet.rebase', country: 'DEU', fleet: first!.id, base: 1 }).ok).toBe(false);
    expect(session.issue({ type: 'fleet.rebase', country: 'DEU', fleet: first!.id, base: second!.base }).ok).toBe(true);
    // It sails there: under way at once, in port only once the voyage is done.
    session.advance(1);
    expect(first!.sea).toBeGreaterThan(0);
    const hours = hoursToPort(land, first!);
    expect(hours).toBeGreaterThan(1);
    session.advance(hours - 1);
    expect(first!.sea).toBeGreaterThan(0);
    session.advance(1);
    expect(first!.sea).toBe(0);
    expect(first!.base).toBe(second!.base);
  });

  it('survive saving and loading, and old saves gain an empty navy', () => {
    const state = start();
    const again = loadGame(saveGame(state));
    expect(fingerprint(again)).toBe(fingerprint(state));

    const old = JSON.parse(saveGame(state));
    old.version = 6;
    old.state.version = 6;
    delete old.state.fleets;
    delete old.state.nextFleetId;
    delete old.state.navalBases;
    for (const id of Object.keys(old.state.countries)) delete old.state.countries[id].convoys;
    const upgraded = loadGame(JSON.stringify(old));
    expect(upgraded.version).toBe(STATE_VERSION);
    expect(upgraded.fleets).toEqual({});
    expect(upgraded.countries.GBR!.convoys).toBe(0);
  });
});

describe('the sea', () => {
  const seaNamed = (name: string) => world.seas.find((s) => s.name === name)!.id;

  it('is cut into named zones that all join up', () => {
    expect(validateWorld(world)).toEqual([]);
    expect(world.seas.length).toBeGreaterThan(100);
    expect(world.seas.length).toBeLessThan(256);
    for (const name of ['North Sea', 'Baltic Sea', 'Mediterranean Sea', 'Black Sea', 'Sea of Japan']) expect(seaNamed(name), name).toBeGreaterThan(0);
    for (const sea of world.seas) expect(findSeaPath(land, 1, sea.id), sea.name).not.toBeNull();
    for (const base of scenario.navalBases) expect(land.seaOf[base.province], base.name).toBeGreaterThan(0);
  });

  it('has the straits and canals that the map grid is too coarse to show', () => {
    expect(world.seas[seaNamed('Black Sea') - 1]!.neighbours).toContain(seaNamed('Aegean Sea'));
    expect(world.seas[seaNamed('Red Sea') - 1]!.neighbours).toContain(seaNamed('Mediterranean Sea'));
    expect(findSeaPath(land, seaNamed('North Sea'), seaNamed('Baltic Sea'))).toEqual([seaNamed('Baltic Sea')]);
    expect(findSeaPath(land, seaNamed('North Sea'), seaNamed('North Sea'))).toEqual([]);
  });

  it('is crossed at the speed of the slowest ship', () => {
    const state = start();
    const fleet = Object.values(state.fleets).find((f) => f.owner === 'DEU')!;
    expect(fleetSpeed(navyRules, fleet)).toBe(navyRules.classes.submarine!.speedKmPerDay);
    fleet.ships = { destroyer: 4 };
    const from = fleetSea(land, fleet), to = land.seaNeighbours[from]![0]!;
    const km = land.seaKm[from]![0]!;
    expect(sailHoursMilli(land, fleet, from, to)).toBe(Math.floor((km * 24 * 1000) / navyRules.classes.destroyer!.speedKmPerDay));
    const session = new GameSession(state, rules, land);
    expect(session.issue({ type: 'fleet.sail', country: 'DEU', fleet: fleet.id, path: [to, from, to] }).ok).toBe(true);
    expect(session.issue({ type: 'fleet.sail', country: 'DEU', fleet: fleet.id, path: [9999] }).ok).toBe(false);
    session.advance(hoursToPort(land, fleet) + 2);
    expect(fleet.sea).toBe(to);
    expect(fleet.path).toEqual([]);
  });
});

describe('sea battles', () => {
  /** The battle rules without contact and retreat, so every day is a day of fighting to the end. */
  const plain: LandData = { ...land, navy: { ...navyRules, battle: { ...navyRules.battle, contact: undefined, retreatOddsMilli: undefined } } };
  /** A German and a British fleet put into the North Sea. */
  const meet = (german: Record<string, number>, british: Record<string, number>, withLand: LandData = plain) => {
    const state = start();
    const session = new GameSession(state, rules, withLand);
    const north = world.seas.find((s) => s.name === 'North Sea')!.id;
    const a = Object.values(state.fleets).find((f) => f.owner === 'DEU')!;
    const b = Object.values(state.fleets).find((f) => f.owner === 'GBR')!;
    a.ships = german; a.sea = north;
    b.ships = british; b.sea = north;
    return { state, session, north, a, b };
  };

  it('are fought only between countries at war, and only at sea', () => {
    const { state, session, north, a } = meet({ battleship: 2 }, { battleship: 2 });
    expect(currentSeaBattles(state, land)).toEqual([]);
    session.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'GBR' });
    session.advance(1);
    const battles = currentSeaBattles(state, land);
    expect(battles.map((x) => x.sea)).toEqual([north]);
    expect(battles[0]!.sides.map((s) => s.country)).toEqual(['DEU', 'GBR']);
    a.sea = 0;
    expect(currentSeaBattles(state, land)).toEqual([]);
  });

  it('sink screens before capital ships, and the stronger side wins', () => {
    const { state, session, a, b } = meet({ battleship: 1, destroyer: 3 }, { battleship: 4, destroyer: 6 });
    session.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'GBR' });
    const hits = Math.floor(((4 * 40 + 6 * 4) * navyRules.battle.dailyHitsMilli) / 1000);
    session.advance(24);
    // One day: the British deal `hits`, give or take the day's luck, which sinks whole destroyers (10 each) and carries the rest over.
    const luck = navyRules.battle.luckMilli ?? 0;
    const most = Math.floor((hits * (1000 + luck)) / 1000), least = Math.floor((hits * (1000 - luck)) / 1000);
    expect(a.ships.destroyer ?? 0).toBeGreaterThanOrEqual(Math.max(0, 3 - Math.floor(most / 10)));
    expect(a.ships.destroyer ?? 0).toBeLessThanOrEqual(Math.max(0, 3 - Math.floor(least / 10)));
    expect(a.ships.battleship).toBe(1);
    session.advance(24 * 30);
    expect(state.fleets[a.id]).toBeUndefined();
    expect(fleetSize(b)).toBeGreaterThan(5);
    expect(currentSeaBattles(state, land)).toEqual([]);
  });

  it('burn oil at sea but not in port, and fight and sail at half strength without it', () => {
    const { state, session, north, a, b } = meet({ battleship: 2, destroyer: 4 }, { battleship: 2 });
    b.sea = 0;
    const daily = fleetFuel(navyRules, a);
    expect(daily).toBe(2 * navyRules.classes.battleship!.fuelDailyTonnes! + 4 * navyRules.classes.destroyer!.fuelDailyTonnes!);
    const burnedIn = (sea: number) => {
      a.sea = sea;
      state.countries.DEU!.resourceStock.oil = 100000;
      const twin = JSON.parse(JSON.stringify(state)) as typeof state;
      twin.fleets[a.id]!.sea = 0;
      session.advance(24);
      new GameSession(twin, rules, land).advance(24);
      return twin.countries.DEU!.resourceStock.oil! - state.countries.DEU!.resourceStock.oil!;
    };
    expect(burnedIn(north)).toBe(daily);
    expect(burnedIn(0)).toBe(0);
    a.sea = north;
    const full = fleetAttack(navyRules, a, state);
    expect(fleetDry(navyRules, a, state)).toBe(false);
    state.countries.DEU!.resourceStock.oil = 0;
    expect(fleetDry(navyRules, a, state)).toBe(true);
    expect(fleetAttack(navyRules, a, state)).toBe(Math.floor(full / 2));
    const to = land.seaNeighbours[north]![0]!;
    a.path = [to];
    a.progressMilli = 0;
    session.advance(1);
    expect(a.progressMilli).toBe(navyRules.outOfFuelMilli);
  });

  it('have luck: each side\'s hits move by up to a fifth from day to day', () => {
    const luck = navyRules.battle.luckMilli!;
    expect(luck).toBeGreaterThan(0);
    const dealt = new Set<number>();
    for (let seed = 1; seed <= 12; seed++) {
      const { state, session, a } = meet({ battleship: 40 }, { battleship: 3 });
      state.rngState = seed * 7919;
      session.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'GBR' });
      const hits = Math.floor((3 * 40 * navyRules.battle.dailyHitsMilli) / 1000);
      session.advance(24);
      const taken = a.damage;
      expect(taken).toBeGreaterThanOrEqual(Math.floor((hits * (1000 - luck)) / 1000));
      expect(taken).toBeLessThanOrEqual(Math.floor((hits * (1000 + luck)) / 1000));
      dealt.add(taken);
    }
    expect(dealt.size).toBeGreaterThan(1);
  });

  it('need contact: fleets in one zone fight only on some days, more often when one is out hunting', () => {
    const contact = navyRules.battle.contact!;
    expect(contact.dailyMilli).toBeLessThan(contact.huntingMilli);
    const daysFought = (mission: boolean) => {
      let fought = 0;
      for (let seed = 1; seed <= 40; seed++) {
        const { state, session, a, b } = meet({ battleship: 4 }, { battleship: 4 }, land);
        state.rngState = seed * 7919;
        if (mission) { b.mission = 'patrol'; b.area = [b.sea]; }
        session.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'GBR' });
        session.advance(24);
        if (a.damage > 0 || fleetSize(a) < 4) fought++;
      }
      return fought;
    };
    const quiet = daysFought(false), hunting = daysFought(true);
    expect(quiet).toBeGreaterThan(0);
    expect(quiet).toBeLessThan(40);
    expect(hunting).toBeGreaterThan(quiet);
  });

  it('send a fleet home after a day against a much stronger enemy', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const { state, session, a } = meet({ battleship: 1, destroyer: 2 }, { battleship: 6 }, land);
      state.rngState = seed * 104729;
      session.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'GBR' });
      session.advance(24);
      if (a.damage === 0 && fleetSize(a) === 3) continue; // no contact that day
      expect(a.dockAt === a.base || a.sea === 0).toBe(true);
      return;
    }
    throw new Error('no contact in 20 tries');
  });

  it('replay identically', () => {
    const run = () => {
      const { state, session, a } = meet({ battleship: 3, light_cruiser: 2, submarine: 5 }, { battleship: 2, carrier: 1, destroyer: 9 });
      session.issue({ type: 'diplomacy.declareWar', country: 'GBR', target: 'DEU' });
      session.issue({ type: 'fleet.rebase', country: 'DEU', fleet: a.id, base: a.base });
      session.advance(24 * 6);
      return fingerprint(state);
    };
    expect(run()).toBe(run());
  });
});

describe('repair in port', () => {
  it('a damaged fleet in its own port mends by the base level each day; at sea it does not', () => {
    const state = start();
    const session = new GameSession(state, rules, land);
    const fleet = Object.values(state.fleets).find((f) => f.owner === 'GBR' && f.sea === 0 && (state.navalBases[f.base] ?? 0) > 0)!;
    const level = state.navalBases[fleet.base]!;
    fleet.damage = 1000;
    session.advance(24);
    expect(fleet.damage).toBe(1000 - Math.floor((1000 * Math.min(1000, navyRules.repairPerLevelMilli! * level)) / 1000));
    const north = world.seas.find((s) => s.name === 'North Sea')!.id;
    const before = fleet.damage;
    fleet.sea = north;
    session.advance(24);
    expect(fleet.damage).toBe(before);
  });
});

describe('the fleet AI', () => {
  it('stays in port at peace, and calls fleets at sea home', () => {
    const state = start();
    expect(planFleetOrders(state, land, 'GBR')).toEqual([]);
    const fleet = Object.values(state.fleets).find((f) => f.owner === 'GBR')!;
    fleet.sea = land.seaOf[fleet.base]!;
    expect(planFleetOrders(state, land, 'GBR')).toEqual([{ type: 'fleet.rebase', country: 'GBR', fleet: fleet.id, base: fleet.base }]);
  });

  it('puts to sea in wartime, seeks out weaker fleets, and the war at sea replays', () => {
    const state = start();
    const session = new GameSession(state, rules, land);
    session.aiCountries = ['DEU', 'GBR'];
    session.issue({ type: 'diplomacy.declareWar', country: 'GBR', target: 'DEU' });
    const before = fleetSizeOf(state, 'DEU') + fleetSizeOf(state, 'GBR');
    session.advance(24 * 60);
    expect(Object.values(state.fleets).some((f) => f.owner === 'GBR' && f.sea > 0)).toBe(true);
    expect(fleetSizeOf(state, 'DEU') + fleetSizeOf(state, 'GBR')).toBeLessThan(before);

    const again = start();
    const replay = new GameSession(again, rules, land);
    for (const entry of session.commandHistory()) replay.schedule(entry);
    replay.advance(24 * 60);
    expect(fingerprint(again)).toBe(fingerprint(state));
  });
});

function fleetSizeOf(state: ReturnType<typeof start>, country: string): number {
  return Object.values(shipTotals(state, country)).reduce((a, b) => a + b, 0);
}
