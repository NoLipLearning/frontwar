import type { WorldMap } from '../../sim';
import { bootStep } from '../boot';
import { fetchFile, readBlob, readJson } from '../fetchFile';
import { nameWorld } from '../names';

export interface LoadedWorld {
  world: WorldMap;
  /** Province ID of every map grid cell. 0 is sea. */
  ids: Uint16Array;
  /** Rivers on the map grid: 255 great river, 128 river, 0 none. */
  rivers: Uint8Array;
  /** Sea zone of every map grid cell. 0 is land or a lake. */
  seas: Uint8Array;
  /** Real elevation at a quarter of the map's size, one byte a cell (0 sea level, 255 high mountains), or null when the image is missing. */
  relief: { width: number; height: number; data: Uint8Array } | null;
  /** For each province ID: index of its state and country in the world lists. */
  stateIndexOf: Uint16Array;
  countryIndexOf: Uint16Array;
  labels: CountryLabel[];
}

export interface CountryLabel {
  /** The country's ID. */
  id: string;
  name: string;
  x: number;
  y: number;
  /** Rough width of the country's main body, in map grid cells. */
  span: number;
  /** The long axis of the main body, in radians from the horizontal (kept within 40 degrees so names read). */
  angle: number;
  /** Length of the main body along that axis, and its thickness across it, in map grid cells. */
  length: number;
  thick: number;
  /** How the body bends: the name follows y = bend * x^2 across the axis (map cells), as a printed atlas curves a name. */
  bend: number;
}

export async function loadWorld(): Promise<LoadedWorld> {
  const [world, image, seas, relief] = await Promise.all([
    fetchFile('map/world.json', readJson<WorldMap>).then((w) => { bootStep('world'); return nameWorld(w); }),
    loadPixels('map/provinces').then(readIds),
    // Sea zones are one grey byte per cell; read back as the red channel.
    loadPixels('map/seas').then(readGrey),
    loadRelief(),
  ]);
  bootStep('map');
  // One breath for the page to say so: setting up the map keeps the browser busy for a moment.
  await new Promise((resolve) => setTimeout(resolve, 0));
  const { ids, rivers } = image;
  if (ids.length !== world.width * world.height) throw new Error('Map image and map data do not match in size');

  const stateIndex: Record<string, number> = {};
  world.states.forEach((s, i) => (stateIndex[s.id] = i));
  const countryIndex: Record<string, number> = {};
  world.countries.forEach((c, i) => (countryIndex[c.id] = i));

  const count = world.provinces.length + 1;
  const stateIndexOf = new Uint16Array(count);
  const countryIndexOf = new Uint16Array(count);
  for (const p of world.provinces) {
    const s = stateIndex[p.state] ?? 0;
    stateIndexOf[p.id] = s;
    countryIndexOf[p.id] = countryIndex[world.states[s]!.country] ?? 0;
  }
  return { world, ids, rivers, seas, relief, stateIndexOf, countryIndexOf, labels: buildLabels(world, countryIndexOf) };
}

/** A canvas nobody sees, for reading pixels back. */
export function scratchCanvas(width: number, height: number): { canvas: OffscreenCanvas | HTMLCanvasElement; ctx: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D } {
  const canvas = typeof OffscreenCanvas === 'undefined' ? Object.assign(document.createElement('canvas'), { width, height }) : new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true }) as OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null;
  if (!ctx) throw new Error(`No ${width} x ${height} canvas for the map`);
  return { canvas, ctx };
}

interface Pixels { width: number; height: number; rgba: Uint8ClampedArray }

async function pixelsOf(path: string): Promise<Pixels> {
  const image = await fetchFile(path, readBlob);
  // The image stores numbers, not colours, so the browser must not adjust it.
  const bitmap = await createImageBitmap(image, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const { width, height } = bitmap;
  const { ctx } = scratchCanvas(width, height);
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  return { width, height, rgba: ctx.getImageData(0, 0, width, height).data };
}

/**
 * A map image as numbers. The lossless WebP is the same picture as the PNG that tools/build-map.mjs makes, in
 * less than half the bytes (tools/art/pack_map.py); the PNG stands in for it where the WebP cannot be read.
 */
const loadPixels = (path: string): Promise<Pixels> => pixelsOf(`${path}.webp`).catch((error: unknown) => {
  console.warn(`${path}.webp could not be read, so the PNG is used:`, error);
  return pixelsOf(`${path}.png`);
});

/** Each pixel as one number, red in the lowest byte (every browser runs on little-endian machines). Four times faster than byte by byte. */
const packed = ({ rgba }: Pixels) => new Uint32Array(rgba.buffer, rgba.byteOffset, rgba.length / 4);

function readIds(pixels: Pixels): { ids: Uint16Array; rivers: Uint8Array } {
  const from = packed(pixels);
  const ids = new Uint16Array(from.length);
  const rivers = new Uint8Array(from.length);
  for (let i = 0; i < from.length; i++) {
    const pixel = from[i]!;
    ids[i] = pixel & 0xffff;
    rivers[i] = (pixel >>> 16) & 0xff;
  }
  return { ids, rivers };
}

function readGrey(pixels: Pixels): Uint8Array {
  const from = packed(pixels);
  const out = new Uint8Array(from.length);
  for (let i = 0; i < from.length; i++) out[i] = from[i]! & 0xff;
  return out;
}

/** The relief image is decoration: without it the map falls back to invented hills. */
async function loadRelief(): Promise<LoadedWorld['relief']> {
  try {
    const pixels = await pixelsOf('map/relief.png');
    return { width: pixels.width, height: pixels.height, data: readGrey(pixels) };
  } catch {
    return null;
  }
}

/** One name per country, placed on the middle of its largest connected landmass. */
function buildLabels(world: WorldMap, countryIndexOf: Uint16Array): CountryLabel[] {
  const provinces = world.provinces;
  const seen = new Uint8Array(provinces.length + 1);
  const best: ({ area: number; members: number[] } | undefined)[] = world.countries.map(() => undefined);
  for (const start of provinces) {
    if (seen[start.id]) continue;
    const country = countryIndexOf[start.id]!;
    const members: number[] = [];
    let area = 0;
    const queue = [start.id];
    seen[start.id] = 1;
    while (queue.length > 0) {
      const id = queue.pop()!;
      const p = provinces[id - 1]!;
      members.push(id);
      area += p.area;
      for (const n of p.neighbours) {
        if (!seen[n] && countryIndexOf[n] === country) {
          seen[n] = 1;
          queue.push(n);
        }
      }
    }
    const current = best[country];
    if (!current || area > current.area) best[country] = { area, members };
  }
  const labels: CountryLabel[] = [];
  best.forEach((body, i) => {
    if (!body) return;
    let sx = 0, sy = 0, minX = Infinity, maxX = -Infinity;
    for (const id of body.members) {
      const p = provinces[id - 1]!;
      sx += p.x * p.area;
      sy += p.y * p.area;
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
    }
    const cx = sx / body.area, cy = sy / body.area;
    // Snap to the nearest province centre so the name never sits in the sea.
    let nearest = provinces[body.members[0]! - 1]!;
    let nearestDist = Infinity;
    for (const id of body.members) {
      const p = provinces[id - 1]!;
      const d = (p.x - cx) ** 2 + (p.y - cy) ** 2;
      if (d < nearestDist) { nearestDist = d; nearest = p; }
    }
    const span = Math.max(maxX - minX, Math.sqrt(body.area));
    const x = (nearest.x + cx) / 2, y = (nearest.y + cy) / 2;
    labels.push({ id: world.countries[i]!.id, name: world.countries[i]!.name, x, y, span, ...shapeOf(body.members.map((id) => provinces[id - 1]!), x, y, world.width) });
  });
  return labels;
}

/**
 * The shape of a body of provinces for its name: the long axis (weighted by area), how long and how thick
 * the body is along it, and a gentle bend fitted to it, so the name can run along the country and curve
 * with it. Only for drawing; nothing here feeds the simulation.
 */
function shapeOf(members: { x: number; y: number; area: number }[], cx: number, cy: number, width: number): { angle: number; length: number; thick: number; bend: number } {
  // Bodies across the edge of the map (the Bering Strait) are unwrapped around the label point.
  const pts = members.map((p) => {
    let dx = p.x - cx;
    if (dx > width / 2) dx -= width;
    if (dx < -width / 2) dx += width;
    return { dx, dy: p.y - cy, w: p.area };
  });
  let sw = 0, sx = 0, sy = 0;
  for (const p of pts) { sw += p.w; sx += p.dx * p.w; sy += p.dy * p.w; }
  const mx = sx / sw, my = sy / sw;
  let cxx = 0, cyy = 0, cxy = 0;
  for (const p of pts) {
    const ax = p.dx - mx, ay = p.dy - my;
    cxx += ax * ax * p.w; cyy += ay * ay * p.w; cxy += ax * ay * p.w;
  }
  let angle = 0.5 * Math.atan2(2 * cxy, cxx - cyy);
  const limit = (40 * Math.PI) / 180;
  angle = Math.max(-limit, Math.min(limit, angle));
  const cos = Math.cos(angle), sin = Math.sin(angle);
  // Along (u) and across (v) the axis, from the label point.
  const uv = pts.map((p) => ({ u: p.dx * cos + p.dy * sin, v: -p.dx * sin + p.dy * cos, w: p.w }));
  const sorted = [...uv].sort((a, b) => a.u - b.u);
  // The middle 90% of the area, so a thin spit of land does not stretch the name.
  const quantile = (q: number) => {
    let acc = 0;
    for (const p of sorted) { acc += p.w; if (acc >= q * sw) return p.u; }
    return sorted[sorted.length - 1]!.u;
  };
  const lo = quantile(0.05), hi = quantile(0.95);
  const length = Math.max(hi - lo, Math.sqrt(sw));
  let vv = 0;
  for (const p of uv) vv += p.v * p.v * p.w;
  const thick = Math.max(Math.sqrt(vv / sw) * 3, Math.sqrt(sw) * 0.5);
  // Least squares for v = a u^2 + b u + c, weighted by area.
  let s0 = 0, s1 = 0, s2 = 0, s3 = 0, s4 = 0, t0 = 0, t1 = 0, t2 = 0;
  for (const p of uv) {
    const u = p.u, u2 = u * u;
    s0 += p.w; s1 += u * p.w; s2 += u2 * p.w; s3 += u2 * u * p.w; s4 += u2 * u2 * p.w;
    t0 += p.v * p.w; t1 += u * p.v * p.w; t2 += u2 * p.v * p.w;
  }
  const det = (m: number[]) => m[0]! * (m[4]! * m[8]! - m[5]! * m[7]!) - m[1]! * (m[3]! * m[8]! - m[5]! * m[6]!) + m[2]! * (m[3]! * m[7]! - m[4]! * m[6]!);
  const d = det([s4, s3, s2, s3, s2, s1, s2, s1, s0]);
  let bend = d !== 0 ? det([t2, s3, s2, t1, s2, s1, t0, s1, s0]) / d : 0;
  // A gentle curve at most: the middle sits no more than a tenth of the length off the line.
  const maxBend = (0.1 * length) / Math.max(1, (length / 2) ** 2);
  bend = Math.max(-maxBend, Math.min(maxBend, bend));
  return { angle, length, thick, bend };
}
