// Splits chosen provinces of the built map into smaller ones (data/map/province-splits.json).
//
// The map builder cuts each state into provinces of an even size. Where the fighting of the period
// was dense (the Low Countries and north-east France in 1940) that gave fronts only a few provinces
// wide, so whole armies piled into one province. A split keeps the old province ID for one part and
// gives the others new IDs after the last one, so every ID that has shipped stays valid ("IDs are
// forever") and old saves load.
//
// Used by tools/build-map.mjs at the end of a build, and on its own (tools/split-provinces.mjs) to
// split the shipped map without rebuilding it from Natural Earth. Deterministic: the same inputs give
// the same map. A build tool, so it may use floating-point maths.

const MIN_BORDER_CELLS = 1;

/**
 * provinceAt: Uint16/Uint32 array of province IDs per pixel (0 = sea or nothing), changed in place.
 * riverAt: river value per pixel (0, 128 = river, 255 = great river). seaAt: sea zone per pixel (0 = land).
 * world: the world.json object, changed in place. kmBetween(a, b): distance between province centres.
 */
export function splitProvinces({ W, H, provinceAt, riverAt, seaAt, world, splits, terrainFixes = [], kmBetween }) {
  const provinces = world.provinces;
  const byId = (id) => provinces[id - 1];
  const states = new Map(world.states.map((s) => [s.id, s]));
  // `changed`: provinces split and their new parts, whose links are worked out again from the pixels.
  const changed = new Set();
  const done = new Set(world.splitDone ?? []);
  let next = provinces.length + 1;
  for (const split of [...splits].sort((a, b) => a.province - b.province)) {
    const parent = byId(split.province);
    if (!parent) throw new Error(`province-splits: no province ${split.province}`);
    if (done.has(parent.id)) continue; // the shipped map carries its splits already
    done.add(parent.id);
    const pixels = [];
    for (let i = 0; i < provinceAt.length; i++) if (provinceAt[i] === parent.id) pixels.push(i);
    const k = Math.min(split.into, Math.floor(pixels.length / 40));
    if (k < 2) continue;
    const xs = pixels.map((i) => i % W), ys = pixels.map((i) => Math.floor(i / W));
    // Seeds: the pixel farthest from the centre, then each next farthest from the seeds so far.
    const cx = xs.reduce((a, b) => a + b, 0) / xs.length, cy = ys.reduce((a, b) => a + b, 0) / ys.length;
    const seeds = [];
    let far = 0, best = -1;
    pixels.forEach((_, j) => { const d = (xs[j] - cx) ** 2 + (ys[j] - cy) ** 2; if (d > best) { best = d; far = j; } });
    seeds.push([xs[far], ys[far]]);
    while (seeds.length < k) {
      best = -1;
      pixels.forEach((_, j) => {
        const d = Math.min(...seeds.map(([sx, sy]) => (xs[j] - sx) ** 2 + (ys[j] - sy) ** 2));
        if (d > best) { best = d; far = j; }
      });
      seeds.push([xs[far], ys[far]]);
    }
    // Lloyd's rounds: parts of about even size and compact shape.
    const part = new Int32Array(pixels.length);
    for (let round = 0; round < 20; round++) {
      pixels.forEach((_, j) => {
        let bi = 0, bd = Infinity;
        seeds.forEach(([sx, sy], s) => { const d = (xs[j] - sx) ** 2 + (ys[j] - sy) ** 2; if (d < bd) { bd = d; bi = s; } });
        part[j] = bi;
      });
      const sum = seeds.map(() => [0, 0, 0]);
      pixels.forEach((_, j) => { sum[part[j]][0] += xs[j]; sum[part[j]][1] += ys[j]; sum[part[j]][2]++; });
      seeds.forEach((s, i) => { if (sum[i][2] > 0) { s[0] = sum[i][0] / sum[i][2]; s[1] = sum[i][1] / sum[i][2]; } });
    }
    // The part nearest the old centre keeps the old ID (and a city, if the old province was one);
    // the rest get new ones in seed order, on the old ground outside the city.
    // A coastal province keeps its ID on a part on the same sea, so its ports and naval bases stay on
    // the coast they were on.
    const onSea = new Array(k).fill(false);
    if (parent.coastal && parent.sea > 0) pixels.forEach((i, j) => {
      const x = xs[j], y = ys[j];
      for (const n of [y * W + ((x + 1) % W), y * W + ((x + W - 1) % W), y + 1 < H ? (y + 1) * W + x : i, y > 0 ? (y - 1) * W + x : i]) if (provinceAt[n] === 0 && seaAt[n] === parent.sea) onSea[part[j]] = true;
    });
    const anyOnSea = onSea.some(Boolean);
    let keep = 0, kd = Infinity;
    seeds.forEach(([sx, sy], s) => { if (anyOnSea && !onSea[s]) return; const d = (sx - parent.x) ** 2 + (sy - parent.y) ** 2; if (d < kd) { kd = d; keep = s; } });
    const ids = seeds.map((_, s) => (s === keep ? parent.id : next++));
    pixels.forEach((i, j) => { provinceAt[i] = ids[part[j]]; });
    const state = states.get(parent.state);
    for (const id of ids) {
      changed.add(id);
      if (id === parent.id) continue;
      provinces.push({ id, state: parent.state, x: 0, y: 0, area: 0, coastal: false, neighbours: [], terrain: parent.terrain === 'urban' ? 'plains' : parent.terrain, rivers: [], km: [], sea: 0 });
      state.provinces.push(id);
    }
    state.provinces.sort((a, b) => a - b);
  }
  world.splitDone = [...done].sort((a, b) => a - b);
  if (changed.size === 0) return 0;
  const touched = changed;
  // Size, centre, coast and sea zone of every touched province, from its pixels.
  const acc = new Map([...touched].map((id) => [id, { n: 0, x: 0, y: 0, shore: new Map() }]));
  const border = new Map(), riverCells = new Map(), greatCells = new Map();
  const bump = (m, key) => m.set(key, (m.get(key) ?? 0) + 1);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, a = provinceAt[i];
    if (!a) continue;
    const mine = acc.get(a);
    if (mine) { mine.n++; mine.x += x; mine.y += y; }
    if (mine) for (const j of [y * W + ((x + W - 1) % W), y > 0 ? (y - 1) * W + x : i, y * W + ((x + 1) % W), y + 1 < H ? (y + 1) * W + x : i]) if (!provinceAt[j] && seaAt[j] > 0) bump(mine.shore, seaAt[j]);
    for (const j of [y * W + ((x + 1) % W), y + 1 < H ? (y + 1) * W + x : i]) {
      const b = provinceAt[j];
      if (!b || b === a) continue;
      if (!touched.has(a) && !touched.has(b)) continue;
      const key = a < b ? a * 65536 + b : b * 65536 + a;
      bump(border, key);
      const river = Math.max(riverAt[i], riverAt[j]);
      if (river) bump(riverCells, key);
      if (river === 255) bump(greatCells, key);
    }
  }
  for (const [id, a] of acc) {
    const p = byId(id);
    if (a.n === 0) continue;
    p.area = a.n;
    p.x = Math.round(a.x / a.n);
    p.y = Math.round(a.y / a.n);
    p.coastal = a.shore.size > 0;
    let sea = 0, most = 0;
    for (const [z, n] of [...a.shore].sort((u, v) => u[0] - v[0])) if (n > most) { most = n; sea = z; }
    p.sea = sea;
  }
  for (const fix of terrainFixes) if (byId(fix.province)) byId(fix.province).terrain = fix.terrain;
  // Links: every pair with a touched province is worked out again from the pixels; others stay.
  for (const p of provinces) {
    if (touched.has(p.id)) { p.neighbours = []; p.rivers = []; continue; }
    const keepN = p.neighbours.map((n, i) => [n, p.km[i]]).filter(([n]) => !touched.has(n));
    p.neighbours = keepN.map(([n]) => n);
    p.km = keepN.map(([, km]) => km);
    p.rivers = p.rivers.filter(([n]) => !touched.has(n));
  }
  for (const [key, cells] of [...border].sort((x, y) => x[0] - y[0])) {
    if (cells < MIN_BORDER_CELLS) continue;
    const a = Math.floor(key / 65536), b = key % 65536;
    byId(a).neighbours.push(b); byId(b).neighbours.push(a);
    const withRiver = riverCells.get(key) ?? 0;
    if (cells >= 3 && withRiver * 3 >= cells) {
      const size = (greatCells.get(key) ?? 0) * 2 >= withRiver ? 2 : 1;
      byId(a).rivers.push([b, size]); byId(b).rivers.push([a, size]);
    }
  }
  for (const p of provinces) {
    const order = p.neighbours.map((n, i) => i).sort((x, y) => p.neighbours[x] - p.neighbours[y]);
    const km = p.km;
    if (touched.has(p.id) || p.neighbours.length !== km.length) {
      p.neighbours = order.map((i) => p.neighbours[i]);
      p.km = p.neighbours.map((n) => (p.id < n ? kmBetween(p, byId(n)) : kmBetween(byId(n), p)));
    } else {
      p.neighbours = order.map((i) => p.neighbours[i]);
      p.km = order.map((i) => km[i]);
    }
    p.rivers.sort((x, y) => x[0] - y[0]);
  }
  return changed.size;
}
