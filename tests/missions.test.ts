import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  GameSession,
  admiralLearns,
  applyCommand,
  buildLandData,
  createInitialState,
  dailyMines,
  dailyNavalMissions,
  fleetAttack,
  fleetSize,
  loadGame,
  openWar,
  raidTable,
  saveGame,
  submarineHiddenMilli,
  validateCommand,
  type Admiral,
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
land.admirals = scenario.admirals;
const start = () => createInitialState({ seed: 3, countries: scenario.countries, states: scenario.states, navalBases: scenario.navalBases, fleets: scenario.fleets });
const fleetsOf = (state: GameState, country: string) => Object.values(state.fleets).filter((f) => f.owner === country).sort((a, b) => (a.id < b.id ? -1 : 1));
const biggest = (state: GameState, country: string) => fleetsOf(state, country).sort((a, b) => fleetSize(b) - fleetSize(a) || (a.id < b.id ? -1 : 1))[0]!;
const home = (f: FleetState) => land.seaOf[f.base]!;
const run = (state: GameState, command: Parameters<typeof applyCommand>[1]) => applyCommand(state, command, rules, land);

describe('splitting and joining fleets', () => {
  it('splits ships off into a new fleet and joins them back', () => {
    const state = start();
    const fleet = biggest(state, 'GBR');
    const before = fleetSize(fleet), destroyers = fleet.ships.destroyer!;
    expect(run(state, { type: 'fleet.split', country: 'GBR', fleet: fleet.id, ships: { destroyer: 4 } }).ok).toBe(true);
    const part = state.fleets[`F${String(state.nextFleetId).padStart(6, '0')}`]!;
    expect(part.ships).toEqual({ destroyer: 4 });
    expect(part.base).toBe(fleet.base);
    expect(fleet.ships.destroyer).toBe(destroyers - 4);
    expect(run(state, { type: 'fleet.merge', country: 'GBR', fleet: part.id, into: fleet.id }).ok).toBe(true);
    expect(fleetSize(fleet)).toBe(before);
    expect(state.fleets[part.id]).toBeUndefined();
  });

  it('refuses bad splits', () => {
    const state = start();
    const fleet = biggest(state, 'GBR');
    expect(validateCommand(state, { type: 'fleet.split', country: 'GBR', fleet: fleet.id, ships: { destroyer: 999 } }, rules, land).ok).toBe(false);
    expect(validateCommand(state, { type: 'fleet.split', country: 'GBR', fleet: fleet.id, ships: { ...fleet.ships } }, rules, land).ok).toBe(false);
    expect(validateCommand(state, { type: 'fleet.split', country: 'DEU', fleet: fleet.id, ships: { destroyer: 1 } }, rules, land).ok).toBe(false);
  });
});

describe('admirals', () => {
  it('lead fleets from the historical list and raise their attack', () => {
    const state = start();
    const fleet = biggest(state, 'GBR');
    const plain = fleetAttack(navy, fleet, state);
    expect(run(state, { type: 'fleet.admiral', country: 'GBR', fleet: fleet.id, name: 'Andrew Cunningham' }).ok).toBe(true);
    expect(fleet.admiral).toEqual({ name: 'Andrew Cunningham', skill: 5 });
    expect(fleetAttack(navy, fleet, state)).toBeGreaterThan(plain);
    expect(validateCommand(state, { type: 'fleet.admiral', country: 'GBR', fleet: fleet.id, name: 'Isoroku Yamamoto' }, rules, land).ok).toBe(false);
    // Moving him to another fleet takes his record with him.
    fleet.admiral!.days = { battle: 3 };
    const other = fleetsOf(state, 'GBR').find((f) => f.id !== fleet.id)!;
    expect(run(state, { type: 'fleet.admiral', country: 'GBR', fleet: other.id, name: 'Andrew Cunningham' }).ok).toBe(true);
    expect(fleet.admiral).toBeUndefined();
    expect(other.admiral!.days).toEqual({ battle: 3 });
  });

  it('grow in skill and earn traits from their work, up to the cap', () => {
    const a = navy.admirals!;
    const admiral: Admiral = { name: 'Test', skill: 1 };
    for (let d = 0; d < a.skillDays[0]!; d++) admiralLearns(a, admiral, 'raid');
    expect(admiral.skill).toBe(2);
    for (let d = 0; d < 100; d++) admiralLearns(a, admiral, 'raid');
    expect(admiral.traits).toContain('wolf_pack');
    for (let d = 0; d < 200; d++) { admiralLearns(a, admiral, 'battle'); admiralLearns(a, admiral, 'escort'); admiralLearns(a, admiral, 'patrol'); }
    expect(admiral.traits!.length).toBe(a.maxTraits);
    for (let d = 0; d < 2000; d++) admiralLearns(a, admiral, 'battle');
    expect(admiral.skill).toBe(5);
  });
});

describe('naval missions', () => {
  it('a raiding mission sinks more convoys than a fleet that only sails', () => {
    const state = start();
    openWar(state, 'DEU', 'GBR');
    const subs = fleetsOf(state, 'DEU').find((f) => (f.ships.submarine ?? 0) > 0)!;
    subs.ships = { submarine: 10 };
    subs.sea = home(subs);
    const plain = raidTable(state, land).get(`r|DEU|${subs.sea}`)!;
    subs.mission = 'raid';
    subs.area = [subs.sea];
    expect(raidTable(state, land).get(`r|DEU|${subs.sea}`)).toBe(Math.floor((plain * navy.missions!.raidMilli) / 1000));
  });

  it('a patrol sails through its area zone by zone', () => {
    const state = start();
    const fleet = biggest(state, 'GBR');
    const zone = home(fleet);
    const next = land.seaNeighbours[zone]![0]!;
    expect(run(state, { type: 'fleet.mission', country: 'GBR', fleet: fleet.id, mission: 'patrol', area: [zone, next] }).ok).toBe(true);
    dailyNavalMissions(state, land);
    expect(fleet.sea).toBe(zone);
    fleet.path = [];
    dailyNavalMissions(state, land);
    expect(fleet.path[fleet.path.length - 1]).toBe(next);
    // Sailing by hand ends the mission.
    expect(run(state, { type: 'fleet.sail', country: 'GBR', fleet: fleet.id, path: [] }).ok).toBe(true);
    expect(fleet.mission).toBeUndefined();
  });

  it('a strike force sails at an enemy spotted in its area and breaks off from a far stronger one', () => {
    const state = start();
    openWar(state, 'DEU', 'GBR');
    const brit = biggest(state, 'GBR');
    const zone = home(brit);
    const next = land.seaNeighbours[zone]![0]!;
    // A British patrol in the next zone sees a small German fleet there.
    const scout = fleetsOf(state, 'GBR').find((f) => f.id !== brit.id)!;
    scout.ships = { destroyer: 1 }; scout.sea = next; scout.mission = 'patrol'; scout.area = [next];
    const german = biggest(state, 'DEU');
    german.ships = { destroyer: 2 }; german.sea = next;
    run(state, { type: 'fleet.mission', country: 'GBR', fleet: brit.id, mission: 'strike', area: [zone, next] });
    dailyNavalMissions(state, land);
    expect(brit.path[brit.path.length - 1]).toBe(next);
    // Swap the odds: a huge German fleet in the British fleet's zone makes it run for port.
    brit.path = []; brit.sea = next;
    german.ships = { battleship: 30 };
    dailyNavalMissions(state, land);
    expect(brit.dockAt).toBe(brit.base);
    expect(brit.restUntilDay).toBeGreaterThan(0);
  });

  it('hides submarines alone in a battle, less the enemy escorts\' detection', () => {
    const state = start();
    openWar(state, 'DEU', 'GBR');
    const subs = fleetsOf(state, 'DEU')[0]!;
    subs.ships = { submarine: 5 };
    const zone = home(subs);
    subs.sea = zone;
    expect(submarineHiddenMilli(state, land, zone, [subs], ['GBR'])).toBe(navy.missions!.submarineHiddenMilli);
    const escort = fleetsOf(state, 'GBR')[0]!;
    escort.sea = zone; escort.mission = 'escort'; escort.area = [zone];
    expect(submarineHiddenMilli(state, land, zone, [subs], ['GBR'])).toBe(navy.missions!.submarineHiddenMilli - navy.missions!.escortDetectionMilli);
    subs.ships = { submarine: 5, destroyer: 1 };
    expect(submarineHiddenMilli(state, land, zone, [subs], ['GBR'])).toBe(0);
  });
});

describe('mines', () => {
  it('are laid up to the cap, strike enemy ships, are swept and drift away', () => {
    const state = start();
    openWar(state, 'DEU', 'GBR');
    const layer = fleetsOf(state, 'DEU')[0]!;
    layer.ships = { destroyer: 100 };
    const zone = home(layer);
    layer.sea = zone; layer.mission = 'mines'; layer.area = [zone];
    for (let d = 0; d < 5; d++) dailyMines(state, land);
    const laid = state.mines[`${zone}|DEU`]!;
    expect(laid).toBeGreaterThan(0);
    expect(laid).toBeLessThanOrEqual(navy.mines!.maxPerZone);
    // A British fleet in the minefield takes damage; the German layer does not.
    const brit = fleetsOf(state, 'GBR')[0]!;
    brit.ships = { battleship: 1 }; brit.sea = zone;
    dailyMines(state, land);
    expect(brit.damage).toBeGreaterThan(0);
    expect(layer.damage).toBe(0);
    // Mines count as raiders on convoy routes.
    expect(raidTable(state, land).get(`r|DEU|${zone}`)).toBeGreaterThan(0);
    // British sweepers clear them.
    layer.mission = undefined;
    brit.ships = { destroyer: 200 }; brit.mission = 'sweep'; brit.area = [zone];
    for (let d = 0; d < 3; d++) dailyMines(state, land);
    expect(state.mines[`${zone}|DEU`]).toBeUndefined();
  });

  it('can only be laid by ships that carry them', () => {
    const state = start();
    const fleet = biggest(state, 'GBR');
    fleet.ships = { battleship: 2 };
    expect(validateCommand(state, { type: 'fleet.mission', country: 'GBR', fleet: fleet.id, mission: 'mines', area: [home(fleet)] }, rules, land).ok).toBe(false);
  });
});

describe('saves', () => {
  it('keep missions, admirals and mines', () => {
    const state = start();
    const fleet = biggest(state, 'GBR');
    run(state, { type: 'fleet.admiral', country: 'GBR', fleet: fleet.id, name: 'John Tovey' });
    run(state, { type: 'fleet.mission', country: 'GBR', fleet: fleet.id, mission: 'escort', area: [home(fleet)] });
    state.mines[`${home(fleet)}|GBR`] = 40;
    const back = loadGame(saveGame(state));
    expect(back.fleets[fleet.id]!.admiral!.name).toBe('John Tovey');
    expect(back.fleets[fleet.id]!.mission).toBe('escort');
    expect(back.mines).toEqual(state.mines);
  });

  it('the computer gives admirals to its fleets and plays on deterministically', () => {
    const play = () => {
      const state = start();
      const session = new GameSession(state, rules, land);
      session.aiCountries = ['DEU', 'GBR'];
      session.issue({ type: 'diplomacy.declareWar', country: 'DEU', target: 'GBR' });
      session.advance(24 * 20);
      return session.state;
    };
    const a = play(), b = play();
    expect(JSON.stringify(a.fleets)).toBe(JSON.stringify(b.fleets));
    expect(fleetsOf(a, 'GBR').some((f) => f.admiral)).toBe(true);
    expect(fleetsOf(a, 'DEU').some((f) => f.mission === 'raid')).toBe(true);
  });
});
