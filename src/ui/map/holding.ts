import table from '../../../data/map/colours.json';
import { holdersOf, type GameState, type LandData, type WorldMap } from '../../sim';

/**
 * Who holds the map today and in which colour. The map file only knows the owners and the countries of
 * 1936; everything drawn reads the game's own owners through here instead, so annexed, liberated and
 * newly risen countries (Manchukuo, a civil war's rebels) show as they are. Drawing only.
 */

export type Rgb = [number, number, number];

/** By province number: who holds it (an occupier, or else its owner) and who owns it. */
export interface Holding {
  holders: readonly string[];
  owners: readonly string[];
}

export function holdingOf(state: GameState, land: LandData): Holding {
  const owners = land.neighbours.map((_, p) => (p === 0 ? '' : state.states[land.state[p] ?? '']?.owner ?? ''));
  return { holders: holdersOf(state, land), owners };
}

/** A short text that changes exactly when some state gets another owner. */
export const ownersKey = (state: GameState): string => Object.values(state.states).map((s) => s.owner).join();
/** A short text that changes exactly when occupied ground changes. */
export const controlKey = (state: GameState): string => Object.entries(state.control).map(([p, id]) => `${p}:${id}`).join();

/** Our own colours for the countries that matter most, chosen apart from their neighbours'. The rest come from the map file. */
export const COLOURS = table.colours as unknown as Record<string, Rgb>;

const distance = (a: Rgb, b: Rgb): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const hashText = (text: string): number => {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
};

/** A colour of middling strength from a hue in degrees and how light it is (0 to 1). */
function fromHue(hue: number, light: number): Rgb {
  const a = 0.5 * Math.min(light, 1 - light);
  const channel = (n: number) => {
    const k = (n + hue / 30) % 12;
    return Math.round(255 * (light - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return [channel(0), channel(8), channel(4)];
}
/** Colours to fall back on, going round the hues from a country's own starting point, in three depths. */
const candidates = (id: string): Rgb[] => Array.from({ length: 36 }, (_, i) => fromHue((hashText(id) + i * 137) % 360, [0.55, 0.4, 0.7][i % 3]!));

/** Neighbours of 1936 are at least this far apart in colour. */
export const APART = 60;

/** The first colour at least APART from all of `others`, or else the one furthest from its nearest. */
function pickApart(options: Rgb[], others: Rgb[]): Rgb {
  let best = options[0]!, gap = -1;
  for (const option of options) {
    const nearest = Math.min(Infinity, ...others.map((o) => distance(option, o)));
    if (nearest >= APART) return option;
    if (nearest > gap) { gap = nearest; best = option; }
  }
  return best;
}

const painted = new WeakMap<WorldMap, Map<string, Rgb>>();

/** The colours of the map file's countries, with any too close to a neighbour's changed. Worked out once per map. */
function coloursOf(world: WorldMap): Map<string, Rgb> {
  let out = painted.get(world);
  if (out) return out;
  out = new Map(Object.entries(COLOURS));
  const country = new Map(world.states.map((s) => [s.id, s.country]));
  const touching = new Map<string, Set<string>>();
  for (const p of world.provinces) {
    const own = country.get(p.state) ?? '';
    for (const n of p.neighbours) {
      const other = country.get(world.provinces[n - 1]?.state ?? '') ?? '';
      if (other === own) continue;
      if (!touching.has(own)) touching.set(own, new Set());
      touching.get(own)!.add(other);
    }
  }
  for (const c of [...world.countries].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    if (out.has(c.id)) continue;
    const near = [...(touching.get(c.id) ?? [])].map((id) => out!.get(id)).filter((x): x is Rgb => x !== undefined);
    out.set(c.id, pickApart([c.colour, ...candidates(c.id)], near));
  }
  painted.set(world, out);
  return out;
}

/** The colour of any country in the game, also those the map file does not know. A rebel side never shares its parent's. */
export function countryColour(world: WorldMap, id: string): Rgb {
  const colours = coloursOf(world);
  let colour = colours.get(id);
  if (!colour) {
    const parent = id.endsWith('_R') ? colours.get(id.slice(0, -2)) : undefined;
    colour = pickApart(candidates(id), parent ? [parent] : []);
    colours.set(id, colour);
  }
  return colour;
}

/** Soft colours for the States and Provinces maps, where a colour only tells one patch from the next. */
export const PATCHES: Rgb[] = [[214, 178, 94], [96, 152, 190], [190, 108, 92], [122, 168, 110], [152, 122, 178], [222, 206, 170], [84, 124, 128], [206, 146, 160], [138, 110, 82]];

/** Gives every patch a number into PATCHES that no patch it touches has (or, when all are taken, the least used around it). */
export function patchNumbers(neighbours: readonly (readonly number[])[]): number[] {
  const out = new Array<number>(neighbours.length).fill(-1);
  neighbours.forEach((around, i) => {
    const used = new Array<number>(PATCHES.length).fill(0);
    for (const n of around) if (n !== i && out[n]! >= 0) used[out[n]!]!++;
    let best = i % PATCHES.length;
    for (let k = 0; k < PATCHES.length; k++) {
      const c = (i + k) % PATCHES.length;
      if (used[c]! < used[best]!) best = c;
    }
    out[i] = best;
  });
  return out;
}
