// Applies data/map/province-splits.json to the shipped map (public/map/provinces.png and world.json)
// without rebuilding it from Natural Earth. Provinces already split (world.json `splitDone`) are left
// alone, so running it twice changes nothing.
//
//   node tools/split-provinces.mjs

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import { splitProvinces } from './lib/split-provinces.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'public', 'map');
const world = JSON.parse(readFileSync(join(OUT, 'world.json'), 'utf8'));
const W = world.width, H = world.height;
const prov = PNG.sync.read(readFileSync(join(OUT, 'provinces.png')));
const seas = PNG.sync.read(readFileSync(join(OUT, 'seas.png')));
const provinceAt = new Uint32Array(W * H), riverAt = new Uint8Array(W * H), seaAt = new Uint8Array(W * H);
const sc = seas.data.length / (W * H);
for (let i = 0; i < W * H; i++) {
  provinceAt[i] = prov.data[i * 4] | (prov.data[i * 4 + 1] << 8);
  riverAt[i] = prov.data[i * 4 + 2];
  seaAt[i] = seas.data[i * sc];
}

const LAT_TOP = world.projection.latTop;
const miller = (latDeg) => 1.25 * Math.log(Math.tan(Math.PI / 4 + 0.4 * (latDeg * Math.PI) / 180));
const SCALE = W / (2 * Math.PI);
const Y_TOP = miller(LAT_TOP);
const latFromY = (y) => ((Math.atan(Math.exp((Y_TOP - y / SCALE) / 1.25)) - Math.PI / 4) / 0.4) * (180 / Math.PI);
const lonLat = (p) => [((p.x / W) * 360 - 180) * (Math.PI / 180), latFromY(p.y) * (Math.PI / 180)];
const kmBetween = (a, b) => {
  const [lonA, latA] = lonLat(a), [lonB, latB] = lonLat(b);
  const h = Math.sin((latB - latA) / 2) ** 2 + Math.cos(latA) * Math.cos(latB) * Math.sin((lonB - lonA) / 2) ** 2;
  return Math.max(5, Math.round(2 * 6371 * Math.asin(Math.sqrt(h))));
};

const splits = JSON.parse(readFileSync(join(ROOT, 'data', 'map', 'province-splits.json'), 'utf8')).splits;
const terrainFixes = JSON.parse(readFileSync(join(ROOT, 'data', 'map', 'terrain-fixes.json'), 'utf8')).fixes;
const before = world.provinces.length;
const n = splitProvinces({ W, H, provinceAt, riverAt, seaAt, world, splits, terrainFixes, kmBetween });
if (n === 0) {
  console.log('Nothing to split: every listed province is split already.');
} else {
  const png = new PNG({ width: W, height: H, colorType: 2, inputHasAlpha: true });
  for (let i = 0; i < W * H; i++) {
    png.data[i * 4] = provinceAt[i] & 255;
    png.data[i * 4 + 1] = provinceAt[i] >> 8;
    png.data[i * 4 + 2] = riverAt[i];
    png.data[i * 4 + 3] = 255;
  }
  writeFileSync(join(OUT, 'provinces.png'), PNG.sync.write(png));
  writeFileSync(join(OUT, 'world.json'), JSON.stringify(world));
  console.log(`Split provinces: ${before} -> ${world.provinces.length} (${n} provinces changed or new).`);
}
