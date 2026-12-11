import type { StateId } from './state';

/**
 * The world map as static data: countries, states, provinces and which provinces touch.
 * It is loaded once and never changes during a game, so it is not part of GameState.
 */
export type ProvinceId = number;

/** Kinds of ground. Combat and movement rules will read these from data. */
export const TERRAINS = ['plains', 'hills', 'mountain', 'desert', 'tundra', 'marsh', 'ice', 'urban', 'forest', 'jungle'] as const;
export type Terrain = (typeof TERRAINS)[number];

export interface WorldCountry {
  id: string;
  name: string;
  colour: [number, number, number];
}

export interface WorldState {
  id: StateId;
  name: string;
  country: string;
  provinces: ProvinceId[];
  /** The middle of the state's largest province, in hundredths of a degree. Flying distances are measured between these. */
  lon?: number;
  lat?: number;
  /** Built-up land in map grid cells (modern extent), a rough guide to where industry sits. */
  builtUp: number;
}

export interface WorldProvince {
  id: ProvinceId;
  state: StateId;
  /** Centre of the province on the map grid. */
  x: number;
  y: number;
  /** Size in map grid cells. */
  area: number;
  /** True when the province touches the sea. Lake shores do not count. */
  coastal: boolean;
  terrain: Terrain;
  neighbours: ProvinceId[];
  /** Kilometres to the centre of each neighbour, in the same order as `neighbours`. */
  km: number[];
  /** Neighbours reached only by crossing a river: [province, 1 for a river or 2 for a great river]. */
  rivers: [ProvinceId, 1 | 2][];
  /** The sea zone the province looks out on, or 0 when it has no open coast. */
  sea: SeaId;
}

export type SeaId = number;

/** A sea zone: a named stretch of open water that fleets sail through and fight in. */
export interface WorldSea {
  id: SeaId;
  name: string;
  /** A point on the zone's own water, for its marker. */
  x: number;
  y: number;
  /** Latitude of the zone's middle, in hundredths of a degree, north positive (its weather follows it). Absent on old maps: 0. */
  lat?: number;
  area: number;
  neighbours: SeaId[];
  /** Kilometres to the middle of each neighbour, in the same order as `neighbours`. */
  km: number[];
}

export interface WorldMap {
  note: string;
  /** Which year's borders the data shows. */
  borders: string;
  width: number;
  height: number;
  projection: { type: string; latTop: number };
  countries: WorldCountry[];
  states: WorldState[];
  provinces: WorldProvince[];
  seas: WorldSea[];
}

/** Checks the map data for mistakes. Returns a list of problems, empty when the map is sound. */
export function validateWorld(world: WorldMap): string[] {
  const problems: string[] = [];
  const countryIds: Record<string, true> = {};
  for (const country of world.countries) {
    if (countryIds[country.id]) problems.push(`Country ${country.id} appears twice`);
    countryIds[country.id] = true;
  }
  const stateById: Record<string, WorldState> = {};
  for (const state of world.states) {
    if (stateById[state.id]) problems.push(`State ${state.id} appears twice`);
    stateById[state.id] = state;
    if (!countryIds[state.country]) problems.push(`State ${state.id} belongs to unknown country ${state.country}`);
    if (state.provinces.length === 0) problems.push(`State ${state.id} has no provinces`);
  }
  const provinceById: Record<number, WorldProvince> = {};
  world.provinces.forEach((province, index) => {
    if (province.id !== index + 1) problems.push(`Province at position ${index} has ID ${province.id}, expected ${index + 1}`);
    provinceById[province.id] = province;
    const state = stateById[province.state];
    if (!state) problems.push(`Province ${province.id} belongs to unknown state ${province.state}`);
    else if (!state.provinces.includes(province.id)) problems.push(`State ${state.id} does not list its province ${province.id}`);
    if (province.x < 0 || province.x >= world.width || province.y < 0 || province.y >= world.height) {
      problems.push(`Province ${province.id} has its centre off the map`);
    }
    if (!TERRAINS.includes(province.terrain)) problems.push(`Province ${province.id} has unknown terrain ${String(province.terrain)}`);
    if (province.area <= 0) problems.push(`Province ${province.id} has no area`);
  });
  for (const state of world.states) {
    for (const id of state.provinces) {
      if (provinceById[id]?.state !== state.id) problems.push(`State ${state.id} lists province ${id}, which is not in it`);
    }
  }
  for (const province of world.provinces) {
    if (province.km.length !== province.neighbours.length || province.km.some((d) => !Number.isInteger(d) || d <= 0)) {
      problems.push(`Province ${province.id} has bad distances to its neighbours`);
    }
    for (const other of province.neighbours) {
      const neighbour = provinceById[other];
      if (!neighbour) problems.push(`Province ${province.id} touches unknown province ${other}`);
      else if (!neighbour.neighbours.includes(province.id)) problems.push(`Province ${province.id} touches ${other} but not the other way round`);
      if (other === province.id) problems.push(`Province ${province.id} touches itself`);
    }
  }
  for (const province of world.provinces) {
    for (const [other, size] of province.rivers) {
      if (!province.neighbours.includes(other)) problems.push(`Province ${province.id} has a river crossing to ${other}, which is not a neighbour`);
      if (!provinceById[other]?.rivers.some(([back, s]) => back === province.id && s === size)) {
        problems.push(`River crossing ${province.id} to ${other} is missing the other way round`);
      }
    }
  }
  world.seas.forEach((sea, index) => {
    if (sea.id !== index + 1) problems.push(`Sea zone at position ${index} has ID ${sea.id}, expected ${index + 1}`);
    if (sea.neighbours.length === 0) problems.push(`Sea zone ${sea.name} touches no other sea`);
    if (sea.km.length !== sea.neighbours.length || sea.km.some((d) => !Number.isInteger(d) || d <= 0)) problems.push(`Sea zone ${sea.name} has bad distances`);
    sea.neighbours.forEach((other, i) => {
      const back = world.seas[other - 1];
      if (!back || other === sea.id) problems.push(`Sea zone ${sea.name} touches unknown sea ${other}`);
      else if (back.km[back.neighbours.indexOf(sea.id)] !== sea.km[i]) problems.push(`Sea zones ${sea.name} and ${back.name} disagree about their link`);
    });
  });
  for (const province of world.provinces) {
    if (province.sea < 0 || province.sea > world.seas.length) problems.push(`Province ${province.id} looks out on unknown sea ${province.sea}`);
    if (province.sea > 0 && !province.coastal) problems.push(`Province ${province.id} has a sea but no coast`);
  }
  return problems;
}
