import { canonicalJson } from './hash';
import { STATE_VERSION, type GameState } from './state';

const SAVE_FORMAT = 'frontwar-save';

interface SaveFile {
  format: typeof SAVE_FORMAT;
  version: number;
  state: unknown;
}

/**
 * Upgrade steps for old saves. Entry N turns a version N state into version N + 1.
 * Add one step every time GameState changes shape, and never edit an old step.
 */
const MIGRATIONS: Record<number, (old: any) => any> = {
  // 1 -> 2: states and construction queues were added. Old saves had no map, so they start empty.
  1: (old) => {
    for (const id of Object.keys(old.countries)) old.countries[id].construction = [];
    old.states = {};
    return old;
  },
  // 2 -> 3: Arsenals, production lines and equipment stockpiles were added.
  2: (old) => {
    for (const id of Object.keys(old.countries)) {
      old.countries[id].production = [];
      old.countries[id].stockpile = {};
    }
    for (const id of Object.keys(old.states)) old.states[id].arsenals = 0;
    return old;
  },
  // 3 -> 4: raw materials were added.
  3: (old) => {
    for (const id of Object.keys(old.countries)) old.countries[id].resourceStock = {};
    for (const id of Object.keys(old.states)) old.states[id].resources = {};
    return old;
  },
  // 4 -> 5: formations on the map were added. Old saves start with none.
  4: (old) => {
    old.units = {};
    old.nextUnitId = 0;
    old.marching = [];
    return old;
  },
  // 5 -> 6: wars, occupation and organisation were added.
  5: (old) => {
    old.wars = [];
    old.control = {};
    for (const id of Object.keys(old.units)) {
      old.units[id].organisationMilli = 1000;
      old.units[id].lastCombatHour = -1;
    }
    return old;
  },
  // 6 -> 7: fleets, naval bases and convoys were added. Old saves start with none.
  6: (old) => {
    old.fleets = {};
    old.nextFleetId = 0;
    old.navalBases = {};
    for (const id of Object.keys(old.countries)) old.countries[id].convoys = 0;
    return old;
  },
  // 7 -> 8: fleets can be at sea. Fleets in old saves are in port.
  7: (old) => {
    for (const id of Object.keys(old.fleets)) Object.assign(old.fleets[id], { sea: 0, path: [], progressMilli: 0, dockAt: 0, damage: 0 });
    return old;
  },
  // 8 -> 9: capitals, ports and convoy losses. Old saves have no capitals on record, so the link rule does not bind them.
  8: (old) => {
    for (const id of Object.keys(old.countries)) Object.assign(old.countries[id], { convoysSunk: 0, convoyLossMilli: 0, capital: 0 });
    old.ports = Object.keys(old.navalBases).map(Number).sort((a: number, b: number) => a - b);
    return old;
  },
  // 9 -> 10: airfields and air wings. Old saves have none.
  9: (old) => {
    Object.assign(old, { airfields: {}, wings: {}, nextWingId: 0 });
    return old;
  },
  // 10 -> 11: Formation designs, recruiting and manpower were added. Old saves have no population
  // figures, so each country's pool is taken as the men in its army (15,000 a formation), a guess.
  10: (old) => {
    old.templates = {};
    old.nextTemplateId = 0;
    const men: Record<string, number> = {};
    for (const id of Object.keys(old.units)) men[old.units[id].owner] = (men[old.units[id].owner] ?? 0) + 15000;
    for (const id of Object.keys(old.countries)) {
      old.countries[id].training = [];
      old.countries[id].manpower = men[id] ?? 0;
      old.countries[id].recruitable = men[id] ?? 0;
    }
    return old;
  },
};

export function saveGame(state: GameState): string {
  const file: SaveFile = { format: SAVE_FORMAT, version: state.version, state };
  return canonicalJson(file);
}

export function loadGame(text: string): GameState {
  const file = JSON.parse(text) as Partial<SaveFile>;
  if (file.format !== SAVE_FORMAT || typeof file.version !== 'number') {
    throw new Error('This is not a FrontWar save file');
  }
  if (file.version > STATE_VERSION) {
    throw new Error(`This save is from a newer version of FrontWar (save ${file.version}, game ${STATE_VERSION})`);
  }
  let state = file.state as any;
  for (let v = file.version; v < STATE_VERSION; v++) {
    const migrate = MIGRATIONS[v];
    if (!migrate) throw new Error(`No upgrade step from save version ${v}`);
    state = migrate(state);
    state.version = v + 1;
  }
  return state as GameState;
}
