// Builds the world map data for FrontWar from Natural Earth (public domain).
//
//   node tools/build-map.mjs
//
// Outputs:
//   public/map/provinces.png  every pixel's province ID in the red and green channels, rivers in blue
//   public/map/world.json     countries, states, provinces, and which provinces touch
//
// Pipeline: regional boundaries are rasterised to a grid, small regions are merged into
// states, and each state is cut into provinces of even size. Provinces are smaller where
// the fighting of the period was dense. The result is deterministic: the same inputs
// always give the same map.
//
// This is a build tool, not part of the simulation, so it may use floating-point maths.

import { createWriteStream, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = join(ROOT, '.cache', 'natural-earth');
const OUT = join(ROOT, 'public', 'map');
const BORDERS_1936 = join(ROOT, 'data', 'map', 'borders-1936.json');
const SOURCE_URL = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/';
const ADMIN1 = 'ne_10m_admin_1_states_provinces.geojson';
const ADMIN0 = 'ne_50m_admin_0_countries.geojson';

// Map grid. Miller cylindrical projection, cropped to leave out Antarctica.
const W = 6144;
const H = 3072;
const LAT_TOP = 84;
const miller = (latDeg) => 1.25 * Math.log(Math.tan(Math.PI / 4 + 0.4 * (latDeg * Math.PI) / 180));
const SCALE = W / (2 * Math.PI);
const Y_TOP = miller(LAT_TOP);
const projX = (lon) => ((lon + 180) / 360) * W;
const projY = (lat) => (Y_TOP - miller(lat)) * SCALE;

// Target sizes in pixels. A density factor above 1 makes states and provinces larger.
const PROVINCE_PX = 540;
const MIN_STATE_PX = 1200;
const DROP_BELOW_PX = 3;

/** Density by region: 1 in Europe, 2 in East Asia, 4 elsewhere. */
function densityFactor(x, y) {
  const lon = (x / W) * 360 - 180;
  const lat = latFromY(y);
  if (lon >= -12 && lon <= 45 && lat >= 34 && lat <= 72) return 1;
  if (lon >= 100 && lon <= 146 && lat >= 20 && lat <= 50) return 2;
  return 4;
}
function latFromY(y) {
  const m = Y_TOP - y / SCALE;
  return ((Math.atan(Math.exp(m / 1.25)) - Math.PI / 4) / 0.4) * (180 / Math.PI);
}

async function fetchCached(name) {
  mkdirSync(CACHE, { recursive: true });
  const path = join(CACHE, name);
  if (!existsSync(path)) {
    console.log(`Downloading ${name} ...`);
    const res = await fetch(SOURCE_URL + name);
    if (!res.ok) throw new Error(`Download failed: ${res.status} ${name}`);
    writeFileSync(path, Buffer.from(await res.arrayBuffer()));
  }
  return JSON.parse(readFileSync(path, 'utf8'));
}

/** Fills a polygon (outer ring plus holes) into the grid using the even-odd rule. */
function fillPolygon(grid, rings, value) {
  const rows = new Map();
  for (const ring of rings) {
    for (let i = 0; i < ring.length - 1; i++) {
      let x0 = projX(ring[i][0]), y0 = projY(ring[i][1]);
      let x1 = projX(ring[i + 1][0]), y1 = projY(ring[i + 1][1]);
      if (y0 === y1) continue;
      if (y0 > y1) { [x0, x1] = [x1, x0]; [y0, y1] = [y1, y0]; }
      const first = Math.max(0, Math.ceil(y0 - 0.5));
      const last = Math.min(H - 1, Math.ceil(y1 - 0.5) - 1);
      for (let row = first; row <= last; row++) {
        const t = (row + 0.5 - y0) / (y1 - y0);
        let list = rows.get(row);
        if (!list) rows.set(row, (list = []));
        list.push(x0 + t * (x1 - x0));
      }
    }
  }
  for (const [row, xs] of rows) {
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const from = Math.max(0, Math.ceil(xs[i] - 0.5));
      const to = Math.min(W - 1, Math.ceil(xs[i + 1] - 0.5) - 1);
      for (let x = from; x <= to; x++) grid[row * W + x] = value;
    }
  }
}

function polygonsOf(geometry) {
  if (!geometry) return [];
  return geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.type === 'MultiPolygon' ? geometry.coordinates : [];
}

/** A pleasant, stable colour for a country from its code. */
function colourFor(code) {
  let h = 2166136261;
  for (const ch of code) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  const hue = h % 360;
  const sat = 38 + ((h >>> 9) % 22);
  const light = 50 + ((h >>> 17) % 16);
  const c = ((1 - Math.abs((2 * light) / 100 - 1)) * sat) / 100;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = light / 100 - c / 2;
  const [r, g, b] = hue < 60 ? [c, x, 0] : hue < 120 ? [x, c, 0] : hue < 180 ? [0, c, x] : hue < 240 ? [0, x, c] : hue < 300 ? [x, 0, c] : [c, 0, x];
  return [r, g, b].map((v) => Math.round((v + m) * 255));
}

async function main() {
  const admin1 = await fetchCached(ADMIN1);
  const admin0 = await fetchCached(ADMIN0);
  const countryNames = new Map(admin0.features.map((f) => [f.properties.ADM0_A3, f.properties.NAME_LONG || f.properties.ADMIN]));

  // 1. Rasterise regions. Sorted so the result does not depend on file order.
  const regions = admin1.features
    .filter((f) => f.geometry && f.properties.adm0_a3 !== 'ATA')
    .sort((a, b) => (a.properties.adm1_code < b.properties.adm1_code ? -1 : a.properties.adm1_code > b.properties.adm1_code ? 1 : 0));
  console.log(`Rasterising ${regions.length} regions at ${W}x${H} ...`);
  const regionAt = new Int32Array(W * H); // 0 is sea, otherwise region index + 1
  regions.forEach((f, i) => {
    for (const rings of polygonsOf(f.geometry)) fillPolygon(regionAt, rings, i + 1);
  });

  // 1b. Large lakes become water. They are remembered so their shores do not count as sea coast.
  const lakeAt = new Uint8Array(W * H);
  const lakes = (await fetchCached('ne_10m_lakes.geojson')).features.filter((f) => f.geometry && f.properties.scalerank <= 1);
  for (const f of lakes) for (const rings of polygonsOf(f.geometry)) fillPolygon(lakeAt, rings, 1);
  for (let i = 0; i < W * H; i++) if (lakeAt[i]) regionAt[i] = 0;

  // 2. Measure regions.
  const n = regions.length + 1;
  const area = new Float64Array(n), sumX = new Float64Array(n), sumY = new Float64Array(n);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const r = regionAt[y * W + x];
    if (r) { area[r]++; sumX[r] += x; sumY[r] += y; }
  }
  // Who held each region in 1936. Regions not named in the borders file keep their modern country.
  const borders = JSON.parse(readFileSync(BORDERS_1936, 'utf8'));
  const unused = new Set(Object.entries(borders.regions).flatMap(([c, names]) => Object.keys(names).map((name) => `${c}/${name}`)));
  const ownerOf = regions.map((f) => {
    const modern = f.properties.adm0_a3;
    const name = f.properties.name_en || f.properties.name;
    const special = borders.regions[modern]?.[name];
    if (special) unused.delete(`${modern}/${name}`);
    return special ?? borders.countries[modern] ?? modern;
  });
  if (unused.size > 0) throw new Error(`Regions in borders-1936.json not found in the map data: ${[...unused].join(', ')}`);
  for (const [id, name] of Object.entries(borders.names)) countryNames.set(id, name);
  const country = (r) => ownerOf[r - 1];
  // English names, with period names where the borders file gives one.
  const stateName = (props, id) => {
    const modern = props.name_en || props.name || id;
    return borders.stateNames[modern] ?? modern.replace(/ (Voivodeship|Oblast|Province|Region)$/, '');
  };

  // 3. Merge small regions into states with union-find.
  const parent = Int32Array.from({ length: n }, (_, i) => i);
  const find = (a) => { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; } return a; };
  const neighbours = Array.from({ length: n }, () => new Set());
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const a = regionAt[y * W + x];
    if (!a) continue;
    const right = regionAt[y * W + ((x + 1) % W)];
    const down = y + 1 < H ? regionAt[(y + 1) * W + x] : 0;
    if (right && right !== a) { neighbours[a].add(right); neighbours[right].add(a); }
    if (down && down !== a) { neighbours[a].add(down); neighbours[down].add(a); }
  }
  const rootArea = Float64Array.from(area), rootX = Float64Array.from(sumX), rootY = Float64Array.from(sumY);
  const biggestMember = Int32Array.from({ length: n }, (_, i) => i);
  const union = (small, big) => {
    parent[small] = big;
    if (area[biggestMember[small]] > area[biggestMember[big]]) biggestMember[big] = biggestMember[small];
    rootArea[big] += rootArea[small]; rootX[big] += rootX[small]; rootY[big] += rootY[small];
    for (const nb of neighbours[small]) neighbours[big].add(nb);
  };
  const minState = (r) => MIN_STATE_PX * densityFactor(rootX[r] / rootArea[r], rootY[r] / rootArea[r]);
  let merged = true;
  while (merged) {
    merged = false;
    const roots = [];
    for (let r = 1; r < n; r++) if (area[r] > 0 && find(r) === r) roots.push(r);
    roots.sort((a, b) => rootArea[a] - rootArea[b] || a - b);
    for (const r of roots) {
      if (find(r) !== r || rootArea[r] >= minState(r)) continue;
      // Prefer the smallest touching state of the same country, to keep states even.
      let best = 0;
      for (const nb of neighbours[r]) {
        const o = find(nb);
        if (o === r || country(o) !== country(r)) continue;
        if (!best || rootArea[o] < rootArea[best] || (rootArea[o] === rootArea[best] && o < best)) best = o;
      }
      if (!best) {
        // No touching neighbour (an island): join the nearest state of the same country.
        let bestDist = Infinity;
        const cx = rootX[r] / rootArea[r], cy = rootY[r] / rootArea[r];
        for (const o of roots) {
          if (o === r || find(o) !== o || country(o) !== country(r)) continue;
          const d = (rootX[o] / rootArea[o] - cx) ** 2 + (rootY[o] / rootArea[o] - cy) ** 2;
          if (d < bestDist) { bestDist = d; best = o; }
        }
      }
      if (best) { union(r, best); merged = true; }
    }
  }

  // 4. Number the states, grouped by country, and drop specks too small to show.
  const stateRoots = [];
  for (let r = 1; r < n; r++) if (area[r] > 0 && find(r) === r && rootArea[r] >= DROP_BELOW_PX) stateRoots.push(r);
  stateRoots.sort((a, b) => (country(a) < country(b) ? -1 : country(a) > country(b) ? 1 : a - b));
  const stateIndexOfRoot = new Map(stateRoots.map((r, i) => [r, i]));
  const statePixels = stateRoots.map(() => []);
  for (let i = 0; i < W * H; i++) {
    const r = regionAt[i];
    if (!r) continue;
    const s = stateIndexOfRoot.get(find(r));
    if (s === undefined) regionAt[i] = 0; else statePixels[s].push(i);
  }

  // 5. Cut each state into provinces: spread seeds far apart, then even the cells out.
  console.log(`Cutting ${stateRoots.length} states into provinces ...`);
  const provinceAt = new Uint16Array(W * H); // 0 is sea
  const provinces = [];
  const states = [];
  const perCountryCount = new Map();
  stateRoots.forEach((root, s) => {
    const pixels = statePixels[s];
    const cx = rootX[root] / rootArea[root], cy = rootY[root] / rootArea[root];
    const count = Math.max(1, Math.round(pixels.length / (PROVINCE_PX * densityFactor(cx, cy))));
    const px = pixels.map((i) => i % W), py = pixels.map((i) => (i / W) | 0);
    let seeds = [];
    const dist = new Float64Array(pixels.length).fill(Infinity);
    let next = 0, bestD = Infinity;
    for (let k = 0; k < pixels.length; k++) {
      const d = (px[k] - cx) ** 2 + (py[k] - cy) ** 2;
      if (d < bestD) { bestD = d; next = k; }
    }
    for (let c = 0; c < count; c++) {
      seeds.push([px[next], py[next]]);
      let far = 0, farD = -1;
      for (let k = 0; k < pixels.length; k++) {
        const d = (px[k] - px[next]) ** 2 + (py[k] - py[next]) ** 2;
        if (d < dist[k]) dist[k] = d;
        if (dist[k] > farD) { farD = dist[k]; far = k; }
      }
      next = far;
    }
    const cell = new Int32Array(pixels.length);
    const assign = () => {
      for (let k = 0; k < pixels.length; k++) {
        let b = 0, bd = Infinity;
        for (let c = 0; c < seeds.length; c++) {
          const d = (px[k] - seeds[c][0]) ** 2 + (py[k] - seeds[c][1]) ** 2;
          if (d < bd) { bd = d; b = c; }
        }
        cell[k] = b;
      }
    };
    assign();
    for (let round = 0; round < 3 && seeds.length > 1; round++) {
      const sx = new Float64Array(seeds.length), sy = new Float64Array(seeds.length), sn = new Float64Array(seeds.length);
      for (let k = 0; k < pixels.length; k++) { sx[cell[k]] += px[k]; sy[cell[k]] += py[k]; sn[cell[k]]++; }
      seeds = seeds.map((seed, c) => (sn[c] ? [sx[c] / sn[c], sy[c] / sn[c]] : seed));
      assign();
    }
    const firstId = provinces.length + 1;
    const cxs = new Float64Array(seeds.length), cys = new Float64Array(seeds.length), cn = new Float64Array(seeds.length);
    for (let k = 0; k < pixels.length; k++) { cxs[cell[k]] += px[k]; cys[cell[k]] += py[k]; cn[cell[k]]++; }
    const localToId = new Int32Array(seeds.length);
    let used = 0;
    for (let c = 0; c < seeds.length; c++) {
      if (!cn[c]) continue;
      localToId[c] = firstId + used++;
      provinces.push({ id: localToId[c], state: '', x: Math.round(cxs[c] / cn[c]), y: Math.round(cys[c] / cn[c]), area: cn[c], coastal: false, neighbours: [] });
    }
    for (let k = 0; k < pixels.length; k++) provinceAt[pixels[k]] = localToId[cell[k]];
    const a3 = country(root);
    const number = (perCountryCount.get(a3) ?? 0) + 1;
    perCountryCount.set(a3, number);
    const id = `${a3}-${String(number).padStart(3, '0')}`;
    const ids = [];
    for (let c = 0; c < seeds.length; c++) if (localToId[c]) { ids.push(localToId[c]); provinces[localToId[c] - 1].state = id; }
    states.push({ id, name: stateName(regions[biggestMember[root] - 1].properties, id), country: a3, provinces: ids });
  });
  if (provinces.length > 65535) throw new Error('Too many provinces for the ID encoding');

  // 6. Which provinces touch, and which touch the sea.
  const pairs = new Set();
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const a = provinceAt[y * W + x];
    const right = provinceAt[y * W + ((x + 1) % W)];
    const down = y + 1 < H ? provinceAt[(y + 1) * W + x] : a;
    for (const b of [right, down]) {
      if (a === b) continue;
      const lake = lakeAt[y * W + x] || lakeAt[y * W + ((x + 1) % W)] || (y + 1 < H && lakeAt[(y + 1) * W + x]);
      if (a === 0) { if (!lake) provinces[b - 1].coastal = true; }
      else if (b === 0) { if (!lake) provinces[a - 1].coastal = true; }
      else pairs.add(a < b ? a * 65536 + b : b * 65536 + a);
    }
  }
  for (const key of pairs) {
    const a = Math.floor(key / 65536), b = key % 65536;
    provinces[a - 1].neighbours.push(b); provinces[b - 1].neighbours.push(a);
  }
  for (const p of provinces) p.neighbours.sort((a, b) => a - b);

  // 6b. Terrain. Physical regions are painted onto the grid, later layers over earlier ones,
  // and each province takes the terrain that covers most of it.
  const TERRAINS = ['plains', 'hills', 'desert', 'tundra', 'marsh', 'mountain', 'ice', 'urban'];
  const CLASS_TERRAIN = {
    Plateau: 'hills', Foothills: 'hills', Desert: 'desert', Tundra: 'tundra', Wetlands: 'marsh', Delta: 'marsh', 'Range/mtn': 'mountain',
  };
  const terrainAt = new Uint8Array(W * H);
  const physical = (await fetchCached('ne_10m_geography_regions_polys.geojson')).features.filter((f) => f.geometry);
  for (const terrain of ['hills', 'desert', 'tundra', 'marsh', 'mountain']) {
    for (const f of physical) {
      if (CLASS_TERRAIN[f.properties.FEATURECLA] !== terrain) continue;
      for (const rings of polygonsOf(f.geometry)) fillPolygon(terrainAt, rings, TERRAINS.indexOf(terrain));
    }
  }
  for (const f of (await fetchCached('ne_10m_glaciated_areas.geojson')).features) {
    for (const rings of polygonsOf(f.geometry)) fillPolygon(terrainAt, rings, TERRAINS.indexOf('ice'));
  }
  const urbanAt = new Uint8Array(W * H);
  for (const f of (await fetchCached('ne_10m_urban_areas.geojson')).features) {
    for (const rings of polygonsOf(f.geometry)) fillPolygon(urbanAt, rings, 1);
  }
  const tally = provinces.map(() => new Float64Array(TERRAINS.length));
  const urbanCount = new Float64Array(provinces.length);
  for (let i = 0; i < W * H; i++) {
    const id = provinceAt[i];
    if (!id) continue;
    tally[id - 1][terrainAt[i]]++;
    if (urbanAt[i]) urbanCount[id - 1]++;
  }
  provinces.forEach((p, i) => {
    const counts = tally[i];
    let best = 0;
    for (let t = 1; t < TERRAINS.length; t++) if (counts[t] > counts[best]) best = t;
    // Built-up land wins when it covers three tenths of the province, whatever lies under it.
    p.builtUp = urbanCount[i];
    p.terrain = urbanCount[i] >= p.area * 0.3 ? 'urban' : TERRAINS[best];
  });

  // Built-up land per state, used to spread a country's industry over its states.
  const provinceState = new Map(states.map((s) => [s.id, s]));
  for (const s of states) s.builtUp = 0;
  for (const p of provinces) { provinceState.get(p.state).builtUp += p.builtUp; delete p.builtUp; }

  // 6c. Rivers, drawn into the blue channel of the map image: 255 for great rivers, 128 for others.
  const riverAt = new Uint8Array(W * H);
  const rivers = (await fetchCached('ne_10m_rivers_lake_centerlines.geojson')).features.filter((f) => f.geometry && f.properties.scalerank <= 7);
  for (const f of rivers) {
    // Rank 4 takes in the Rhine, Oder, Seine and Dnieper alongside the Danube and Volga.
    const value = f.properties.scalerank <= 4 ? 255 : 128;
    const lines = f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates;
    for (const line of lines) {
      for (let i = 0; i + 1 < line.length; i++) {
        const x0 = projX(line[i][0]), y0 = projY(line[i][1]), x1 = projX(line[i + 1][0]), y1 = projY(line[i + 1][1]);
        if (Math.abs(x1 - x0) > W / 2) continue; // crosses the edge of the map
        const steps = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 2));
        for (let k = 0; k <= steps; k++) {
          const x = Math.floor(x0 + ((x1 - x0) * k) / steps), y = Math.floor(y0 + ((y1 - y0) * k) / steps);
          if (x < 0 || x >= W || y < 0 || y >= H) continue;
          const at = y * W + x;
          if (provinceAt[at] && riverAt[at] < value) riverAt[at] = value;
        }
      }
    }
  }

  // 6d. River crossings. Two provinces are divided by a river when a river runs along
  // at least a third of their shared border.
  const borderCells = new Map(), riverCells = new Map(), greatCells = new Map();
  const bump = (map, key) => map.set(key, (map.get(key) ?? 0) + 1);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, a = provinceAt[i];
    if (!a) continue;
    for (const j of [y * W + ((x + 1) % W), y + 1 < H ? (y + 1) * W + x : i]) {
      const b = provinceAt[j];
      if (!b || b === a) continue;
      const key = a < b ? a * 65536 + b : b * 65536 + a;
      bump(borderCells, key);
      const river = Math.max(riverAt[i], riverAt[j]);
      if (river) bump(riverCells, key);
      if (river === 255) bump(greatCells, key);
    }
  }
  for (const p of provinces) p.rivers = [];
  for (const [key, cells] of [...borderCells].sort((x, y) => x[0] - y[0])) {
    const withRiver = riverCells.get(key) ?? 0;
    if (cells < 3 || withRiver * 3 < cells) continue;
    const size = (greatCells.get(key) ?? 0) * 2 >= withRiver ? 2 : 1;
    const a = Math.floor(key / 65536), b = key % 65536;
    provinces[a - 1].rivers.push([b, size]); provinces[b - 1].rivers.push([a, size]);
  }
  for (const p of provinces) p.rivers.sort((x, y) => x[0] - y[0]);

  // 6e. Distances. For every neighbour, the distance in kilometres between the two province
  // centres along the Earth's surface. Armies use this to work out how long a march takes.
  // It is worked out here, once, so that the game itself only ever handles whole numbers.
  const lonLat = (p) => [((p.x / W) * 360 - 180) * (Math.PI / 180), latFromY(p.y) * (Math.PI / 180)];
  const kmBetween = (a, b) => {
    const [lonA, latA] = lonLat(a), [lonB, latB] = lonLat(b);
    const h = Math.sin((latB - latA) / 2) ** 2 + Math.cos(latA) * Math.cos(latB) * Math.sin((lonB - lonA) / 2) ** 2;
    return Math.max(5, Math.round(2 * 6371 * Math.asin(Math.sqrt(h))));
  };
  for (const p of provinces) {
    // The lower ID always goes first, so both directions get exactly the same number.
    p.km = p.neighbours.map((n) => (p.id < n ? kmBetween(p, provinces[n - 1]) : kmBetween(provinces[n - 1], p)));
  }

  // 7. Write the outputs.
  const countryIds = [...new Set(states.map((s) => s.country))].sort();
  const countries = countryIds.map((id) => ({ id, name: countryNames.get(id) ?? id, colour: colourFor(id) }));
  mkdirSync(OUT, { recursive: true });
  const png = new PNG({ width: W, height: H, colorType: 2, inputHasAlpha: true });
  for (let i = 0; i < W * H; i++) {
    png.data[i * 4] = provinceAt[i] & 255;
    png.data[i * 4 + 1] = provinceAt[i] >> 8;
    png.data[i * 4 + 2] = riverAt[i];
    png.data[i * 4 + 3] = 255;
  }
  await new Promise((resolve, reject) => png.pack().pipe(createWriteStream(join(OUT, 'provinces.png'))).on('finish', resolve).on('error', reject));
  const world = {
    note: 'Generated by tools/build-map.mjs from Natural Earth (public domain). Do not edit by hand.',
    borders: '1936 in Europe and the Soviet Union (approximate), modern elsewhere',
    width: W, height: H,
    projection: { type: 'miller', latTop: LAT_TOP },
    countries, states, provinces,
  };
  writeFileSync(join(OUT, 'world.json'), JSON.stringify(world));
  const europe = provinces.filter((p) => densityFactor(p.x, p.y) === 1).length;
  console.log(`Done: ${countries.length} countries, ${states.length} states, ${provinces.length} provinces (${europe} in Europe).`);
}

main().catch((e) => { console.error(e); process.exit(1); });
