import type { WorldMap } from '../../sim';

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
  name: string;
  x: number;
  y: number;
  /** Rough width of the country's main body, in map grid cells. */
  span: number;
}

const base = import.meta.env.BASE_URL;

export async function loadWorld(): Promise<LoadedWorld> {
  const [world, image] = await Promise.all([
    fetch(`${base}map/world.json`).then((r) => {
      if (!r.ok) throw new Error(`world.json: ${r.status}`);
      return r.json() as Promise<WorldMap>;
    }),
    loadIds(`${base}map/provinces.png`),
  ]);
  // Sea zones are one grey byte per cell; read back as the red channel.
  const seas = await loadGrey(`${base}map/seas.png`);
  const relief = await loadRelief(`${base}map/relief.png`);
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

async function loadIds(url: string): Promise<{ ids: Uint16Array; rivers: Uint8Array }> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`provinces.png: ${response.status}`);
  // The image stores numbers, not colours, so the browser must not adjust it.
  const bitmap = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  const rgba = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  const ids = new Uint16Array(canvas.width * canvas.height);
  const rivers = new Uint8Array(ids.length);
  for (let i = 0; i < ids.length; i++) {
    ids[i] = rgba[i * 4]! | (rgba[i * 4 + 1]! << 8);
    rivers[i] = rgba[i * 4 + 2]!;
  }
  return { ids, rivers };
}

/** The relief image is decoration: without it the map falls back to invented hills. */
async function loadRelief(url: string): Promise<LoadedWorld['relief']> {
  try {
    const response = await fetch(url);
    if (!response.ok) return null;
    const bitmap = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    const rgba = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const data = new Uint8Array(canvas.width * canvas.height);
    for (let i = 0; i < data.length; i++) data[i] = rgba[i * 4]!;
    return { width: canvas.width, height: canvas.height, data };
  } catch {
    return null;
  }
}

async function loadGrey(url: string): Promise<Uint8Array> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  const bitmap = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  const rgba = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  const out = new Uint8Array(canvas.width * canvas.height);
  for (let i = 0; i < out.length; i++) out[i] = rgba[i * 4]!;
  return out;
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
    labels.push({ name: world.countries[i]!.name, x: (nearest.x + cx) / 2, y: (nearest.y + cy) / 2, span });
  });
  return labels;
}
