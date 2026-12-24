import { canonicalJson } from './hash';
import { STATE_VERSION, type GameState } from './state';
import { conflictsFromPairs } from './wars';
import { MATERIALS_1936, MATERIAL_STOCKS_1936 } from './materials-1936';

const SAVE_FORMAT = 'frontwar-save';

/**
 * What a save says about where it came from, beside the game itself. It is not part of the
 * game state, so it never changes the fingerprint. Saves from before it have none.
 */
export interface SaveStamp {
  /** The version of FrontWar that wrote the save. */
  game: string;
  /** A fingerprint of the rule books (and mods) the game was played with. */
  rules: string;
  /** Mods in use, by name, in load order. */
  mods?: string[];
}

interface SaveFile {
  format: typeof SAVE_FORMAT;
  version: number;
  state: unknown;
  stamp?: SaveStamp;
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
  // 10 -> 11: intelligence. Countries in old saves start with no bureau and no broken codes.
  10: (old) => {
    for (const id of Object.keys(old.countries)) Object.assign(old.countries[id], { intelBureau: 0, intelCounter: 0, intelFocus: '', decryptTarget: '', decryptMilli: 0, codesBroken: {} });
    return old;
  },
  // 11 -> 12: research. Old saves start with nothing researched, not even the 1936 basics.
  11: (old) => {
    for (const id of Object.keys(old.countries)) old.countries[id].research = { active: [], done: [], partial: {}, bonus: {} };
    return old;
  },
  // 12 -> 13: atomic strikes are kept on record. Old saves have none.
  12: (old) => {
    old.atomicStrikes = [];
    return old;
  },
  // 13 -> 14: surrender, peace conferences, occupation and the end of the game.
  // Each state's home country is taken to be its owner when the save is loaded. The game ends in 2100.
  13: (old) => {
    for (const id of Object.keys(old.countries)) old.countries[id].overlord = '';
    for (const id of Object.keys(old.states)) old.states[id].core = old.states[id].owner;
    Object.assign(old, { occupation: {}, conferences: [], peaceLog: [], endHour: 1437624, outcome: null });
    return old;
  },
  // 14 -> 15: politics and diplomacy. Old saves get a quiet default government for every country.
  14: (old) => {
    old.politics = {};
    for (const id of Object.keys(old.countries).sort()) {
      old.politics[id] = {
        ideology: 'authoritarian', headOfState: '', headOfGovernment: '', party: '', popularity: { authoritarian: 1000 },
        stabilityBaseMilli: 500, warSupportBaseMilli: 100, laws: { conscription: 'volunteer', economy: 'civilian', trade: 'open_trade' },
        advisors: [], overlord: '', nextElectionDay: -1, populationThousands: 0, justifying: [], warGoals: [],
      };
    }
    const warStarters: Record<string, string> = {};
    for (const w of old.wars ?? []) warStarters[w] = w.split('|')[0];
    old.diplomacy = { alarmMilli: 0, factions: {}, nextFactionId: 0, guarantees: [], pacts: [], offers: [], nextOfferId: 0, warStarters, events: [] };
    return old;
  },
  // 15 -> 16: Agendas. Old saves start with nothing picked.
  15: (old) => {
    old.agendas = {};
    return old;
  },
  // 16 -> 17: armies and Operations. Old saves have none.
  16: (old) => {
    Object.assign(old, { armies: {}, nextArmyId: 0 });
    for (const id of Object.keys(old.countries)) old.countries[id].armiesRaised = 0;
    return old;
  },
  // 17 -> 18: Formation designs, recruiting and manpower were added. Old saves have no population
  // figures, so each country's pool is taken as the men in its army (15,000 a formation), a guess.
  17: (old) => {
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
  // 18 -> 19: people. Old saves have no census, so their states start empty and do not grow.
  18: (old) => {
    for (const id of Object.keys(old.states)) Object.assign(old.states[id], { population: 0, births: 0, deaths: 0 });
    return old;
  },
  // 19 -> 20: wars became records with two sides and a leader each. The old pairs are grouped
  // into wars that fight exactly the same pairs. `conflictsFromPairs` is kept unchanged for this step.
  19: (old) => {
    const day = Math.floor(old.hour / 24);
    old.conflicts = conflictsFromPairs(old.wars ?? [], old.diplomacy?.warStarters ?? {}, old.diplomacy?.warSince ?? {}, day);
    old.nextConflictId = old.conflicts.length;
    return old;
  },
  // 20 -> 21: Shipyards take building slots like factories. A state that already holds (or is
  // building) more than its room is given the room it needs, so nothing is lost.
  20: (old) => {
    const queued: Record<string, number> = {};
    for (const c of Object.keys(old.countries ?? {}).sort()) {
      for (const p of old.countries[c].construction ?? []) {
        if (p.building === 'workshop' || p.building === 'arsenal' || p.building === 'shipyard') queued[p.state] = (queued[p.state] ?? 0) + 1;
      }
    }
    for (const id of Object.keys(old.states ?? {}).sort()) {
      const s = old.states[id];
      const used = s.workshops + s.arsenals + (s.shipyards ?? 0) + (queued[id] ?? 0);
      if (used > s.slots) s.slots = used;
    }
    return old;
  },
  // 21 -> 22: naval missions and mines. Nobody has laid any mines yet; fleets have no mission or admiral.
  21: (old) => {
    old.mines ??= {};
    return old;
  },
  // 22 -> 23: tanks split into light, medium and heavy, each with its own research line. A
  // country in an old save that already fielded mediums or heavies in 1936 (France, Britain and the
  // Soviet Union), or had gone two light tank generations past 1936, is given the first
  // medium tank; the Soviet Union and anyone past the fifth light tank the first heavy one too.
  22: (old) => {
    const mediums = ['FRA', 'GBR', 'SUN'];
    for (const id of Object.keys(old.countries ?? {}).sort()) {
      const done: string[] | undefined = old.countries[id].research?.done;
      if (!done) continue;
      if ((mediums.includes(id) || done.includes('light_tank_3')) && !done.includes('medium_tank_1')) done.push('medium_tank_1');
      if ((id === 'SUN' || done.includes('light_tank_5')) && !done.includes('heavy_tank_1')) done.push('heavy_tank_1');
      done.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    }
    return old;
  },
  // 23 -> 24: Aluminium, chromium, rubber and tungsten. Every state gets the deposits it had in the
  // 1936 start, and every country the 1936 store of them, so lines that now need them keep working.
  23: (old) => {
    for (const id of Object.keys(MATERIALS_1936).sort()) {
      const s = old.states?.[id];
      if (!s) continue;
      s.resources ??= {};
      for (const r of Object.keys(MATERIALS_1936[id]!).sort()) if (s.resources[r] === undefined) s.resources[r] = MATERIALS_1936[id]![r];
    }
    for (const id of Object.keys(MATERIAL_STOCKS_1936).sort()) {
      const c = old.countries?.[id];
      if (!c) continue;
      c.resourceStock ??= {};
      for (const r of Object.keys(MATERIAL_STOCKS_1936[id]!).sort()) if (c.resourceStock[r] === undefined) c.resourceStock[r] = MATERIAL_STOCKS_1936[id]![r];
    }
    return old;
  },
  // 24 -> 25: formations carry what they were fed at midnight (UnitState.fedMilli), only while it fell
  // short. Without it they count as fed until the first midnight, so nothing has to be added.
  24: (old) => ({ ...old, version: 25 }),
};

export function saveGame(state: GameState, stamp?: SaveStamp): string {
  const file: SaveFile = { format: SAVE_FORMAT, version: state.version, state };
  if (stamp) file.stamp = stamp;
  return canonicalJson(file);
}

/** Where a save came from, read without loading the game. Null for saves that carry no stamp. */
export function readSaveStamp(text: string): SaveStamp | null {
  try {
    const file = JSON.parse(text) as Partial<SaveFile>;
    const stamp = file.stamp;
    return stamp && typeof stamp.game === 'string' && typeof stamp.rules === 'string' ? stamp : null;
  } catch {
    return null;
  }
}

/** The save format version of a save, or null when the text is not a FrontWar save. */
export function readSaveVersion(text: string): number | null {
  try {
    const file = JSON.parse(text) as Partial<SaveFile>;
    return file.format === SAVE_FORMAT && typeof file.version === 'number' ? file.version : null;
  } catch {
    return null;
  }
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
