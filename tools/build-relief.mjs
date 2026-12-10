// Builds the map's relief image (public/map/relief.png) from real elevation.
//
// Source: the Terrain Tiles open dataset on AWS (terrarium encoding), which combines SRTM,
// GMTED2010 and ETOPO1 among others. See data/map/RELIEF-SOURCE.md for the credits it asks for.
// The tiles are web-mercator; this tool reprojects them onto the game's Miller grid at a
// quarter of the map's size. Each pixel is one grey byte: 0 is sea level or below, 255 is
// MAX_M metres or more, on a square-root scale so hills show as well as the great ranges.
//
// The image is only used to draw the ground (hill shading and bare high rock). The rules of
// terrain (data in world.json) do not read it.
//
//   node tools/build-relief.mjs            (needs network access to s3.amazonaws.com;
//                                           behind a proxy run with NODE_USE_ENV_PROXY=1)
import { createWriteStream } from 'node:fs';
import { join } from 'node:path';
import { PNG } from 'pngjs';

const ZOOM = 3;
const TILE = 256;
const W = 6144 / 4, H = 3072 / 4;
const LAT_TOP = 84;
const MAX_M = 6000;
const miller = (latDeg) => 1.25 * Math.log(Math.tan(Math.PI / 4 + 0.4 * (latDeg * Math.PI) / 180));
const Y_TOP = miller(LAT_TOP);
// Same projection as tools/build-map.mjs: x is longitude, y is Miller from latTop down.
const SCALE = 6144 / (2 * Math.PI);
const inverseMiller = (y) => (2.5 * (Math.atan(Math.exp(0.8 * y)) - Math.PI / 4) * 180) / Math.PI;

const n = 1 << ZOOM;
const size = n * TILE;
const metres = new Float32Array(size * size);
async function tile(x, y) {
  const url = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${ZOOM}/${x}/${y}.png`;
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`${response.status}`);
      const png = PNG.sync.read(Buffer.from(await response.arrayBuffer()));
      for (let ty = 0; ty < TILE; ty++) for (let tx = 0; tx < TILE; tx++) {
        const i = (ty * TILE + tx) * 4;
        metres[(y * TILE + ty) * size + x * TILE + tx] = png.data[i] * 256 + png.data[i + 1] + png.data[i + 2] / 256 - 32768;
      }
      return;
    } catch (error) {
      if (attempt >= 4) throw new Error(`Could not fetch ${url}: ${error.message}`);
      await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
    }
  }
}
const jobs = [];
for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) jobs.push([x, y]);
for (let i = 0; i < jobs.length; i += 8) await Promise.all(jobs.slice(i, i + 8).map(([x, y]) => tile(x, y)));

const sample = (fx, fy) => {
  const x0 = Math.floor(fx), y0 = Math.max(0, Math.min(size - 1, Math.floor(fy)));
  const x1 = x0 + 1, y1 = Math.min(size - 1, y0 + 1);
  const ax = fx - x0, ay = fy - Math.floor(fy);
  const at = (x, y) => metres[y * size + (((x % size) + size) % size)];
  return (at(x0, y0) * (1 - ax) + at(x1, y0) * ax) * (1 - ay) + (at(x0, y1) * (1 - ax) + at(x1, y1) * ax) * ay;
};
const out = new PNG({ width: W, height: H, colorType: 0, inputColorType: 0, bitDepth: 8 });
let highest = 0;
for (let py = 0; py < H; py++) {
  const lat = inverseMiller(Y_TOP - ((py + 0.5) * 4) / SCALE);
  const rad = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180;
  const my = ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * size - 0.5;
  for (let px = 0; px < W; px++) {
    const m = sample(((px + 0.5) / W) * size - 0.5, my);
    highest = Math.max(highest, m);
    out.data[py * W + px] = m <= 0 ? 0 : Math.min(255, Math.round(Math.sqrt(m / MAX_M) * 255));
  }
}
await new Promise((resolve, reject) => out.pack().pipe(createWriteStream(join(process.cwd(), 'public/map/relief.png'))).on('finish', resolve).on('error', reject));
console.log(`Wrote public/map/relief.png (${W} x ${H}), highest point ${Math.round(highest)} m`);
