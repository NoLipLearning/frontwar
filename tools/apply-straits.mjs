// Marks the strait crossings of data/map/strait-crossings.json on the shipped map (public/map/world.json)
// without rebuilding it. Safe to run again: links already marked are left as they are.
import { readFileSync, writeFileSync } from 'node:fs';
import { applyStraits } from './lib/straits.mjs';
const world = JSON.parse(readFileSync('public/map/world.json', 'utf8'));
const { crossings } = JSON.parse(readFileSync('data/map/strait-crossings.json', 'utf8'));
const n = applyStraits(world, crossings);
if (n > 0) writeFileSync('public/map/world.json', JSON.stringify(world));
console.log(`${n} province links marked as strait crossings`);
