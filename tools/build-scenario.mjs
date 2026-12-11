// Builds the 1936 starting scenario from the historical figures in data/history.
//
//   node tools/build-scenario.mjs
//
// Output: public/scenario/1936.json  countries and what every state starts with.
//
// How history becomes game numbers (all of it is in this file so it can be checked):
//
// 1. A country's industry is its population times its income per person above a
//    subsistence level. Income below that level is taken to be farming for food,
//    which builds nothing.
// 2. One Workshop stands for a fixed amount of that industrial income.
// 3. A country's Workshops are spread over its states in proportion to built-up
//    land, with a small share by land area so that no region is empty by rule.
//    The source for built-up land is modern, so this split is an estimate until
//    regional 1936 figures are compiled.
//
// 4. Arsenals: the great powers start with the number in data/history/arsenals_1936.csv
//    (ranked by how far each had rearmed; the country's total industry is unchanged, only
//    the split). Everyone else starts with a tenth of its industry as Arsenals. They are
//    placed in the most industrial states.
//
// 5. Armies. A country's army personnel (League of Nations Armaments Year-Book 1936, as
//    reported in the press) is divided by the size of one division to give its number
//    of formations. Where only a total for all services is known, 85% is taken as army.
//    Where there is no figure at all, 0.4% of the population is assumed to be under
//    arms, capped at 30 formations, and the country is marked as an estimate. Armoured
//    formations come from data/history/formations_1936.csv; the rest are infantry.
//    Formations are spread over a country's states in proportion to industry.
//
// 6. Air forces. A country's starting aircraft is, in order of preference: a first-line total
//    dated 1935 or later in air_forces_1936.csv; the first aircraft figure in
//    armed_forces_1936.csv; an older first-line total; or, where only air personnel is known,
//    one aircraft for every 9 men (Japan's ratio; an estimate). Poland's and Czechoslovakia's
//    totals are from 1939 and 1938, the nearest on record.
//    Roles on record are folded into the game's three types: fighters; bombers (bomber,
//    transport bomber, torpedo bomber, naval); close support (dive bomber, attack, army
//    co-operation, reconnaissance). Where the record gives squadrons and not aircraft, the
//    shares of squadrons are used. A part the record leaves open goes to the types it does not
//    count. Every country with no roles on record is split 35% fighters, 30% close support, 35% bombers: an estimate near
//    the average of the countries that do have a split. Aircraft are grouped in wings of 100.
//    Airfields come from airfields_1936.csv, each in the state where it lies, and a country's
//    wings go to its fields by role where the record gives one. A country with no airfield on
//    record gets one in its capital's state and its most industrial states (an estimate).
//  - Fortifications come from fortifications_1936.csv: each place raises the fort level of the
//    state around it (the highest level on record counts).
//
// 7. Politics. Governments, leaders on 1 January 1936, support for each ideology, stability, war
//    support and the three laws come from politics_1936.csv. Support figures are FrontWar's own
//    estimates from the last elections and the strength of each movement (see SOURCES.md); a row
//    that does not add up to 100 is scaled to fit. Colonies, protectorates, puppets, satellites,
//    mandates and dependencies in countries_1936.csv answer to their overlord and share its
//    government type when they have no row of their own. Other countries with no row get a quiet
//    default (authoritarian, volunteer army, civilian economy). Treaties, factions and the wars
//    already under way come from treaties_1936.csv. Starting Alarm is set below.
//
// 7. Manpower. 3% of the 1936 population (League of Nations Statistical Year-Book) can be
//    called up, the share set in data/rules/land.json; the men already in the starting army
//    are taken off it. 3% is FrontWar's own figure for peacetime service laws: it lets
//    Germany call up about 2 million men before any new law.
//
// 7. People and raw materials by state: see the "People" and "Raw materials where they are mined"
//    sections near the end of this file.
//
// Countries with no figure in data/history get one Workshop and are marked as
// placeholders in the output.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

const SUBSISTENCE_USD = 900;             // income per person that builds no industry (2011 international dollars)
const USD_PER_WORKSHOP = 6_500_000_000;  // industrial income one Workshop stands for
const USD_1990_TO_2011 = 1.57;           // price-level bridge, from countries present in both sources
const AREA_SHARE = 0.05;                 // part of a country's industry spread by land area rather than built-up land
const MAX_SLOTS = 30;
// Share of a country's industry that starts as Arsenals. A flat placeholder: it will be replaced
// by each country's 1936 military spending share once that is compiled in data/history.
const ARSENAL_SHARE = 0.1;
const MEN_PER_FORMATION = 15_000;        // army personnel one starting formation stands for
const ARMY_SHARE_OF_ALL_SERVICES = 0.85;
const ASSUMED_ARMY_SHARE_OF_PEOPLE = 0.004;
const MAX_ASSUMED_FORMATIONS = 30;
const MIN_ESTIMATED_CONVOYS = 3;         // least given to a country with a port but no merchant fleet on record
const GRT_PER_CONVOY = 25_000;           // merchant tonnage one convoy stands for
const HEAVY_SHARE_OF_CRUISERS = 1 / 3;   // where the source does not split cruisers into heavy and light
const MEN_PER_AIRCRAFT = 9;               // where only air personnel is on record (Japan: 9,122 men, 1,025 aircraft)
const AIR_SHARES = [['fighter', 0.35], ['close_support', 0.3], ['bomber', 0.35]]; // where no split by role is on record
const AIR_ROLE_TO_TYPE = { fighter: 'fighter', bomber: 'bomber', transport_bomber: 'bomber', torpedo_bomber: 'bomber', naval: 'bomber', dive_bomber: 'close_support', attack: 'close_support', army_cooperation: 'close_support', reconnaissance: 'close_support' };
const AIRCRAFT_PER_AIRFIELD = 400;       // one starting airfield for this many aircraft
const BASE_MAX_DISTANCE_PX = 60;         // a naval base further than this from any coast province is left out

function readCsv(name) {
  const [header, ...lines] = readFileSync(join(ROOT, 'data', 'history', name), 'utf8').trim().split(/\r?\n/);
  const keys = splitCsvLine(header);
  return lines.map((line) => Object.fromEntries(splitCsvLine(line).map((v, i) => [keys[i], v])));
}
function splitCsvLine(line) {
  const out = [];
  let cur = '', quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') quoted = false; else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { out.push(cur); cur = ''; } else cur += ch;
  }
  out.push(cur);
  return out;
}

const world = JSON.parse(readFileSync(join(ROOT, 'public', 'map', 'world.json'), 'utf8'));

// Population in thousands: the whole-country row, plus regions listed separately from it.
const population = new Map();
const wholeRows = new Set();
for (const row of readCsv('population_1936.csv')) {
  const value = Number(row.population_thousands);
  if (!value) continue;
  if (row.region === '') { population.set(row.country_id, (population.get(row.country_id) ?? 0) + value); wholeRows.add(row.country_id); }
}
// Germany's census row leaves out the Saar, returned in 1935 and listed on its own.
for (const row of readCsv('population_1936.csv')) {
  if (row.country_id === 'DEU' && row.region === 'Saar') population.set('DEU', population.get('DEU') + Number(row.population_thousands));
}

// Income per person in 2011 dollars, and where the figure came from.
const income = new Map();
for (const row of readCsv('industry_1936.csv')) {
  const direct = Number(row.gdp_per_capita_1936_intl_usd_2011);
  if (direct) { income.set(row.country_id, { usd: direct, basis: 'Maddison Project 2023, 1936' }); continue; }
  const gdp = Number(row.gdp_1938_billion_intl_usd_1990);
  const people = Number(row.population_1938_millions) || (population.get(row.country_id) ?? 0) / 1000;
  if (gdp && people) {
    income.set(row.country_id, { usd: Math.round((gdp * 1000 / people) * USD_1990_TO_2011), basis: 'Harrison 1998 (1938), converted to 2011 prices' });
  }
}

// Yearly raw material output in thousand tonnes. Lignite counts at two ninths of hard coal,
// the usual heat-value conversion. Countries with no steel figure yet have none.
const LIGNITE_AS_COAL = 2 / 9;
// Aluminium is counted as the metal in the bauxite a state mines: about four tonnes of bauxite
// make two of alumina and one of aluminium (Encyclopaedia Britannica, "aluminum processing: ores").
const BAUXITE_PER_ALUMINIUM = 4;
// Colonies the source lists under their own names but the map draws inside a modern country.
const COLONY_ON_MAP = { XML: 'MYS', XBN: 'MYS', XIC: 'VNM' };
const mapCountry = (id) => COLONY_ON_MAP[id] ?? id;
/** Whole thousands (or whole tonnes for tungsten), never rounding a real output down to nothing. */
const whole = (x) => (x > 0 ? Math.max(1, Math.round(x)) : 0);
// Raw figures by country on the map, in the source's units. A country row's blank column takes the
// sum of its region rows (Malaya's tungsten is listed only by Federated and Unfederated States).
const RAW_COLUMNS = { coal: 'coal_kt', lignite: 'lignite_kt', oil: 'crude_oil_kt', steel: 'steel_kt', bauxite: 'bauxite_kt', chromite: 'chromite_kt', tungsten: 'tungsten_ore_t', rubber: 'natural_rubber_kt' };
const rawByCountry = new Map();
{
  const whole = new Map(), regions = new Map();
  for (const row of readCsv('resources_1936.csv')) {
    const into = row.region === '' ? whole : regions;
    const id = row.country_id;
    const sums = into.get(id) ?? {};
    for (const [kind, col] of Object.entries(RAW_COLUMNS)) sums[kind] = (sums[kind] ?? 0) + Number(row[col] || 0);
    into.set(id, sums);
  }
  for (const id of [...new Set([...whole.keys(), ...regions.keys()])].sort()) {
    const own = whole.get(id) ?? {}, parts = regions.get(id) ?? {};
    const target = rawByCountry.get(mapCountry(id)) ?? {};
    for (const kind of Object.keys(RAW_COLUMNS)) target[kind] = (target[kind] ?? 0) + (own[kind] || parts[kind] || 0);
    rawByCountry.set(mapCountry(id), target);
  }
}
/** Game raw materials from raw figures: coal with lignite at its heat value, aluminium from bauxite. */
const gameResources = (raw) => ({
  coal: Math.round((raw.coal ?? 0) + (raw.lignite ?? 0) * LIGNITE_AS_COAL),
  oil: Math.round(raw.oil ?? 0),
  steel: Math.round(raw.steel ?? 0),
  aluminium: whole((raw.bauxite ?? 0) / BAUXITE_PER_ALUMINIUM),
  chromium: whole(raw.chromite ?? 0),
  rubber: whole(raw.rubber ?? 0),
  tungsten: whole(raw.tungsten ?? 0),
});
const resourceOutput = new Map();
for (const [id, raw] of rawByCountry) resourceOutput.set(id, gameResources(raw));

const tier = (usd) => (usd >= 5500 ? 4 : usd >= 3000 ? 3 : usd >= 1500 ? 2 : 1);

const statesOf = new Map();
for (const s of world.states) {
  if (!statesOf.has(s.country)) statesOf.set(s.country, []);
  statesOf.get(s.country).push(s);
}
const provinceArea = new Map(world.provinces.map((p) => [p.id, p.area]));

// Hand-set 1936 Arsenals for the great powers (see step 4 above).
const setArsenals = new Map(readCsv('arsenals_1936.csv').map((row) => [row.country_id, Number(row.arsenals)]));
const arsenalsFor = (id, workshops) => (setArsenals.has(id) ? Math.min(workshops - 1, setArsenals.get(id)) : workshops >= 5 ? Math.round(workshops * ARSENAL_SHARE) : 0);

const countries = [];
const states = [];
for (const country of world.countries) {
  const people = population.get(country.id);
  const pay = income.get(country.id);
  const known = Boolean(people && pay);
  const workshops = known ? Math.max(1, Math.round((people * 1000 * Math.max(0, pay.usd - SUBSISTENCE_USD)) / USD_PER_WORKSHOP)) : 1;
  const infrastructure = known ? tier(pay.usd) : 1;
  countries.push({
    id: country.id,
    name: country.name,
    populationThousands: people ?? null,
    incomePerPersonUsd: pay?.usd ?? null,
    workshops: workshops - arsenalsFor(country.id, workshops),
    arsenals: arsenalsFor(country.id, workshops),
    basis: known ? `League of Nations Statistical Year-Book (population); ${pay.basis} (income)` : 'placeholder: no figure compiled yet',
  });

  // Spread the Workshops over the states with the largest-remainder method.
  const list = statesOf.get(country.id) ?? [];
  const area = list.map((s) => s.provinces.reduce((sum, id) => sum + provinceArea.get(id), 0));
  const totalArea = area.reduce((a, b) => a + b, 0) || 1;
  const totalBuilt = list.reduce((a, s) => a + s.builtUp, 0);
  const weight = list.map((s, i) => (totalBuilt > 0 ? (1 - AREA_SHARE) * (s.builtUp / totalBuilt) + AREA_SHARE * (area[i] / totalArea) : area[i] / totalArea));
  const exact = weight.map((w) => w * workshops);
  const given = exact.map(Math.floor);
  let left = workshops - given.reduce((a, b) => a + b, 0);
  const order = exact.map((v, i) => i).sort((a, b) => (exact[b] - given[b]) - (exact[a] - given[a]) || (list[a].id < list[b].id ? -1 : 1));
  for (const i of order) { if (left <= 0) break; given[i]++; left--; }
  // Arsenals go one at a time to the states with the most industry left.
  let arsenalsLeft = arsenalsFor(country.id, workshops);
  const arsenals = given.map(() => 0);
  while (arsenalsLeft > 0) {
    // Only a state with a Workshop left can take one: a bare state must never win the pick,
    // or the rest of the country's Arsenals were lost (Germany 21 of 25, Japan 7 of 15).
    let best = -1;
    for (let i = 0; i < given.length; i++) {
      if (given[i] <= 0) continue;
      if (best < 0 || given[i] - arsenals[i] * 9 > given[best] - arsenals[best] * 9) best = i;
    }
    if (best < 0) break;
    given[best]--; arsenals[best]++; arsenalsLeft--;
  }
  // Raw materials are spread over the states by their industry. An estimate until deposits are mapped.
  const yearly = resourceOutput.get(country.id) ?? {};
  const industry = given.map((w, i) => w + arsenals[i]);
  const industryTotal = industry.reduce((a, b) => a + b, 0) || 1;
  const biggest = industry.indexOf(Math.max(...industry));
  const resources = list.map(() => ({}));
  for (const [resource, amount] of Object.entries(yearly)) {
    if (!amount) continue;
    let handed = 0;
    list.forEach((s, i) => {
      const part = Math.floor((amount * industry[i]) / industryTotal);
      if (part > 0) resources[i][resource] = part;
      handed += part;
    });
    if (list.length > 0 && amount - handed > 0) resources[biggest][resource] = (resources[biggest][resource] ?? 0) + amount - handed;
  }
  list.forEach((s, i) => {
    states.push({
      id: s.id,
      owner: country.id,
      workshops: given[i],
      arsenals: arsenals[i],
      resources: resources[i],
      infrastructure,
      slots: Math.min(MAX_SLOTS, Math.ceil((given[i] + arsenals[i]) * 1.5) + 3),
    });
  });
}
states.sort((a, b) => (a.id < b.id ? -1 : 1));
// Ground held in 1936 by someone other than the country the map gives it to (holders_1936.csv).
// The state keeps its industry; `core` records whose it is, which is what liberation gives back.
// A holder that the map does not draw (Manchukuo, the Chinese Communists) becomes a country of its own,
// named in countries_1936.csv. Its states keep the industry they had; its people are counted from them.
const countryRows = new Map(readCsv('countries_1936.csv').map((r) => [r.country_id, r]));
for (const row of readCsv('holders_1936.csv')) {
  if (countries.some((c) => c.id === row.holder) || !countryRows.has(row.holder)) continue;
  countries.push({
    id: row.holder,
    name: countryRows.get(row.holder).name_1936,
    populationThousands: population.get(row.holder) ?? null,
    incomePerPersonUsd: income.get(row.holder)?.usd ?? null,
    workshops: 0,
    arsenals: 0,
    basis: 'held ground (holders_1936.csv): industry stays with the states it holds',
  });
}
for (const row of readCsv('holders_1936.csv')) {
  const held = states.find((s) => s.id === row.state_id);
  if (!held || !countries.some((c) => c.id === row.holder)) { console.warn(`  holders_1936.csv: ${row.state_id} or ${row.holder} is not on the map`); continue; }
  held.owner = row.holder;
  held.core = row.core || row.holder;
}

// Armies.
const armyMen = new Map(), armyBasis = new Map();
for (const row of readCsv('armed_forces_1936.csv')) {
  if (row.measure !== 'personnel' || armyMen.has(row.country_id)) continue;
  if (row.branch === 'army') { armyMen.set(row.country_id, Number(row.value)); armyBasis.set(row.country_id, row.source_id); }
  else if (row.branch === 'all') { armyMen.set(row.country_id, Math.round(Number(row.value) * ARMY_SHARE_OF_ALL_SERVICES)); armyBasis.set(row.country_id, row.source_id); }
}
const special = new Map();
for (const row of readCsv('formations_1936.csv')) {
  if (!special.has(row.country_id)) special.set(row.country_id, []);
  special.get(row.country_id).push([row.formation, Number(row.count)]);
}
const provincesOfState = new Map(world.states.map((s) => [s.id, [...s.provinces].sort((a, b) => a - b)]));
const units = [];
for (const country of countries) {
  let total;
  if (armyMen.has(country.id)) {
    total = Math.max(1, Math.round(armyMen.get(country.id) / MEN_PER_FORMATION));
    country.armyBasis = armyBasis.get(country.id);
  } else if (country.populationThousands) {
    total = Math.min(MAX_ASSUMED_FORMATIONS, Math.max(1, Math.round((country.populationThousands * 1000 * ASSUMED_ARMY_SHARE_OF_PEOPLE) / MEN_PER_FORMATION)));
    country.armyBasis = 'estimate';
  } else {
    total = 0;
    country.armyBasis = 'none';
  }
  country.formations = total;
  const mine = states.filter((s) => s.owner === country.id);
  if (total === 0 || mine.length === 0) { country.formations = 0; continue; }
  // Spread over states by industry, largest remainders first, ties by state ID.
  const weights = mine.map((s) => s.workshops + s.arsenals + 1);
  const sum = weights.reduce((a, b) => a + b, 0);
  const exact = weights.map((w) => (total * w) / sum);
  const counts = exact.map(Math.floor);
  const order = mine.map((_, i) => i).sort((a, b) => (exact[b] - counts[b]) - (exact[a] - counts[a]) || (mine[a].id < mine[b].id ? -1 : 1));
  for (let k = 0, left = total - counts.reduce((a, b) => a + b, 0); left > 0; k++, left--) counts[order[k % order.length]]++;
  const kinds = [];
  for (const [formation, count] of special.get(country.id) ?? []) for (let i = 0; i < count && kinds.length < total; i++) kinds.push(formation);
  while (kinds.length < total) kinds.push('infantry');
  let next = 0;
  mine.forEach((s, i) => {
    const provinces = provincesOfState.get(s.id);
    for (let n = 0; n < counts[i]; n++) units.push({ owner: country.id, formation: kinds[next++], province: provinces[n % provinces.length] });
  });
}

// Garrisons abroad (garrisons_1936.csv): some of a country's own formations stand on ground it
// does not own, such as Japan's Kwantung Army in Manchukuo. They are moved, not added.
for (const row of readCsv('garrisons_1936.csv')) {
  const where = row.state_ids.split(' ').flatMap((id) => provincesOfState.get(id) ?? []);
  const mine = units.filter((u) => u.owner === row.country_id && u.formation === 'infantry');
  const n = Math.min(Number(row.formations), mine.length);
  if (where.length === 0 || n === 0) { console.warn(`  garrisons_1936.csv: nothing to place for ${row.country_id}`); continue; }
  for (let i = 0; i < n; i++) mine[mine.length - 1 - i].province = where[i % where.length];
}

// Manpower. Men a country can still call up: a share of its 1936 population (data/rules/land.json,
// manpower.recruitableShareMilli), less the army already serving. With no population figure,
// the serving army is taken as the whole recruitable pool.
const MANPOWER = JSON.parse(readFileSync(join(ROOT, 'data', 'rules', 'land.json'), 'utf8')).manpower;
for (const country of countries) {
  const serving = (country.formations ?? 0) * MEN_PER_FORMATION;
  const pool = country.populationThousands ? Math.round((country.populationThousands * 1000 * MANPOWER.recruitableShareMilli) / 1000) : serving;
  country.recruitable = Math.max(pool, serving);
  country.manpower = Math.max(0, pool - serving);
}

// Navies. Ships that are built, by class, from navy_1936.csv. Ships still building arrive with Shipyards.
// Where the source gives one cruiser figure, a third are taken as heavy (an estimate).
const navyRules = JSON.parse(readFileSync(join(ROOT, 'data', 'rules', 'navy.json'), 'utf8'));
const miller = (latDeg) => 1.25 * Math.log(Math.tan(Math.PI / 4 + 0.4 * (latDeg * Math.PI) / 180));
const projX = (lon) => ((lon + 180) / 360) * world.width;
const projY = (lat) => (miller(world.projection.latTop) - miller(lat)) * (world.width / (2 * Math.PI));
const ownerOfState = new Map(states.map((s) => [s.id, s.owner]));
const coast = world.provinces.filter((p) => p.coastal && p.sea > 0);
const navalBases = [];
const baseAt = new Set();
for (const row of readCsv('naval_bases_1936.csv')) {
  const x = projX(Number(row.lon)), y = projY(Number(row.lat));
  // Nearest free coast province, and for preference one on the ground of the base's own country.
  let best, bestD = Infinity;
  for (const own of [true, false]) {
    for (const p of coast) {
      if (baseAt.has(p.id) || (own && ownerOfState.get(p.state) !== row.country_id)) continue;
      const d = (p.x - x) ** 2 + (p.y - y) ** 2;
      if (d < bestD || (d === bestD && p.id < best.id)) { best = p; bestD = d; }
    }
    if (best && Math.sqrt(bestD) <= BASE_MAX_DISTANCE_PX) break;
    if (own) { best = undefined; bestD = Infinity; }
  }
  if (!best || Math.sqrt(bestD) > BASE_MAX_DISTANCE_PX) { console.warn(`  Naval base left out: ${row.base_name_1936}`); continue; }
  baseAt.add(best.id);
  navalBases.push({ province: best.id, name: row.base_name_1936, level: navyRules.baseLevels[row.kind] ?? 1, owner: ownerOfState.get(best.state) });
}
navalBases.sort((a, b) => a.province - b.province);
const ships = new Map();
for (const row of readCsv('navy_1936.csv')) {
  const built = Number(row.built) || 0;
  if (!ships.has(row.country_id)) ships.set(row.country_id, {});
  const mine = ships.get(row.country_id);
  const add = (kind, n) => { if (n > 0) mine[kind] = (mine[kind] ?? 0) + n; };
  if (row.ship_class === 'cruiser') {
    const heavy = Math.round(built * HEAVY_SHARE_OF_CRUISERS);
    add('heavy_cruiser', heavy);
    add('light_cruiser', built - heavy);
  } else if (navyRules.classes[row.ship_class]) add(row.ship_class, built);
  else throw new Error(`Unknown ship class ${row.ship_class}`);
}
// Each navy is spread evenly over the bases on its own ground, one fleet to a base.
const fleets = [];
for (const [owner, mine] of [...ships].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
  const bases = navalBases.filter((b) => b.owner === owner);
  if (bases.length === 0) { console.warn(`  ${owner} has ships but no naval base on the map`); continue; }
  bases.forEach((base, i) => {
    const share = {};
    for (const kind of Object.keys(mine).sort()) {
      const n = Math.floor(mine[kind] / bases.length) + (i < mine[kind] % bases.length ? 1 : 0);
      if (n > 0) share[kind] = n;
    }
    if (Object.keys(share).length > 0) fleets.push({ owner, base: base.province, ships: share });
  });
}
// Capitals and commercial ports, each on the nearest province of its own country.
const nearest = (list, lon, lat) => {
  const x = projX(Number(lon)), y = projY(Number(lat));
  let best, bestD = Infinity;
  for (const p of list) {
    const d = (p.x - x) ** 2 + (p.y - y) ** 2;
    if (d < bestD || (d === bestD && p.id < best.id)) { best = p; bestD = d; }
  }
  return best && Math.sqrt(bestD) <= BASE_MAX_DISTANCE_PX ? best : undefined;
};
for (const row of readCsv('capitals_1936.csv')) {
  const country = countries.find((c) => c.id === row.country_id);
  if (!country) continue;
  const at = nearest(world.provinces.filter((p) => ownerOfState.get(p.state) === row.country_id), row.lon, row.lat);
  if (at) { country.capital = at.id; country.capitalName = row.capital_1936; }
  else console.warn(`  Capital left out: ${row.capital_1936} (${row.country_id})`);
}
const ports = [];
const portAt = new Set(navalBases.map((b) => b.province));
for (const row of readCsv('commercial_ports_1936.csv')) {
  const at = nearest(coast.filter((p) => ownerOfState.get(p.state) === row.country_id), row.lon, row.lat) ?? nearest(coast, row.lon, row.lat);
  if (!at) { console.warn(`  Port left out: ${row.port_1936}`); continue; }
  if (portAt.has(at.id)) continue;
  portAt.add(at.id);
  ports.push({ province: at.id, name: row.port_1936 });
}
ports.sort((a, b) => a.province - b.province);
// Convoys from sea-going merchant tonnage on 1 July 1936 (Lloyd's Register figures).
// Tonnage the source gives only as a lump ("British dominions and colonies", "all other countries") is shared
// among the countries that have a port but no row of their own, by population. That share is an estimate.
let pooledGrt = 0;
for (const row of readCsv('merchant_fleet_1936.csv')) {
  if (row.fleet_area !== 'sea') continue;
  const country = countries.find((c) => c.id === row.country_id);
  if (country) { country.convoys = Math.round(Number(row.gross_register_tons) / GRT_PER_CONVOY); country.convoyBasis = row.source_id; }
  else if (row.country_id === 'XBE' || row.country_id === 'XOT') pooledGrt += Number(row.gross_register_tons) || 0;
}
const portOwners = new Set([...navalBases.map((b) => b.owner), ...ports.map((p) => ownerOfState.get(world.provinces[p.province - 1].state))]);
const sharers = countries.filter((c) => c.convoys === undefined && portOwners.has(c.id) && c.populationThousands);
const sharedPeople = sharers.reduce((sum, c) => sum + c.populationThousands, 0);
for (const c of sharers) {
  c.convoys = Math.max(MIN_ESTIMATED_CONVOYS, Math.round((pooledGrt / GRT_PER_CONVOY) * (c.populationThousands / sharedPeople)));
  c.convoyBasis = 'estimate';
}

// Air forces and airfields.
const airRules = JSON.parse(readFileSync(join(ROOT, 'data', 'rules', 'air.json'), 'utf8'));
const airRows = readCsv('air_forces_1936.csv').filter((r) => r.basis === 'first_line');
const aircraft = new Map();
// 1. A first-line total dated 1935 or later.
for (const row of airRows) {
  if (row.role === 'all' && row.aircraft && row.date >= '1935' && !aircraft.has(row.country_id)) aircraft.set(row.country_id, { planes: Number(row.aircraft), basis: `${row.source_id} (${row.date})` });
}
// 2. The first aircraft figure in the armed forces file.
const airMen = new Map();
for (const row of readCsv('armed_forces_1936.csv')) {
  if (row.branch !== 'air' && row.branch !== 'navy_air') continue;
  if (row.measure === 'aircraft' && !aircraft.has(row.country_id)) aircraft.set(row.country_id, { planes: Number(row.value), basis: `${row.source_id} (${row.date})` });
  if (row.measure === 'personnel') airMen.set(row.country_id, (airMen.get(row.country_id) ?? 0) + Number(row.value));
}
// 3. An older first-line total. 4. Air personnel.
for (const row of airRows) {
  if (row.role === 'all' && row.aircraft && !aircraft.has(row.country_id)) aircraft.set(row.country_id, { planes: Number(row.aircraft), basis: `${row.source_id} (${row.date})` });
}
for (const [id, men] of airMen) if (!aircraft.has(id)) aircraft.set(id, { planes: Math.round(men / MEN_PER_AIRCRAFT), basis: 'estimate from air personnel' });
// Roles on record, folded into the game's three types. Aircraft counts are preferred to squadron counts.
const roleWeights = new Map();
for (const measure of ['aircraft', 'squadrons']) {
  for (const row of airRows) {
    const type = AIR_ROLE_TO_TYPE[row.role];
    if (!type || !row[measure]) continue;
    const mine = roleWeights.get(row.country_id) ?? { measure, total: 0, byType: {} };
    if (mine.measure !== measure) continue;
    roleWeights.set(row.country_id, mine);
    mine.byType[type] = (mine.byType[type] ?? 0) + Number(row[measure]);
  }
  // The whole the roles are a part of: the sum of the rows, or the squadron total where the source gives one.
  for (const [id, mine] of roleWeights) {
    if (mine.measure !== measure || mine.total > 0) continue;
    const whole = airRows.find((r) => r.country_id === id && r.role === 'all' && r[measure] && measure === 'squadrons');
    mine.total = Math.max(whole ? Number(whole[measure]) : 0, Object.values(mine.byType).reduce((a, b) => a + b, 0));
  }
}
/** A country's aircraft by type: the shares on record, and the default split for any part the record leaves open. */
function splitByRole(id, planes) {
  const mine = roleWeights.get(id);
  const known = mine ? Object.values(mine.byType).reduce((a, b) => a + b, 0) : 0;
  const open = mine ? (mine.total - known) / mine.total : 1;
  // The open part goes to the types the record does not count, or to all three when it counts every one.
  const unlisted = AIR_SHARES.filter(([type]) => !mine?.byType[type]);
  const pool = unlisted.length > 0 ? unlisted : AIR_SHARES;
  const poolSum = pool.reduce((sum, [, share]) => sum + share, 0);
  return AIR_SHARES.map(([type]) => {
    const openShare = (pool.find(([t]) => t === type)?.[1] ?? 0) / poolSum;
    return [type, Math.round(planes * ((mine ? (mine.byType[type] ?? 0) / mine.total : 0) + open * openShare))];
  });
}
const stateOfProvince = new Map(world.provinces.map((p) => [p.id, p.state]));
// Airfields on record, each in the state of the nearest province of its country (or of whoever holds that ground).
const knownFields = new Map(); // state -> { names, roles }
for (const row of readCsv('airfields_1936.csv')) {
  // On its own country's ground where that country is on the map; a point far from it is a mistake in the record and is left out.
  const own = world.provinces.filter((p) => ownerOfState.get(p.state) === row.country_id);
  const at = own.length > 0 ? nearest(own, row.lon, row.lat) : nearest(world.provinces, row.lon, row.lat);
  if (!at) { console.warn(`  Airfield left out: ${row.airfield_1936}`); continue; }
  const entry = knownFields.get(at.state) ?? { names: [], roles: [] };
  knownFields.set(at.state, entry);
  entry.names.push(row.airfield_1936);
  entry.roles.push(AIR_ROLE_TO_TYPE[row.role] ?? '');
}
const airfields = [];
const wings = [];
for (const country of countries) {
  const mine = states.filter((s) => s.owner === country.id).sort((a, b) => (b.workshops + b.arsenals) - (a.workshops + a.arsenals) || (a.id < b.id ? -1 : 1));
  if (mine.length === 0) continue;
  const force = aircraft.get(country.id);
  const planes = force?.planes ?? 0;
  let fields = mine.filter((s) => knownFields.has(s.id)).map((s) => s.id).sort();
  const recorded = fields.length > 0;
  if (!recorded) {
    // No airfield on record: the capital's state, then the most industrial states.
    const capitalState = stateOfProvince.get(country.capital);
    if (capitalState && mine.some((s) => s.id === capitalState)) fields.push(capitalState);
    for (const s of mine) {
      if (fields.length >= Math.max(1, Math.ceil(planes / AIRCRAFT_PER_AIRFIELD))) break;
      if (!fields.includes(s.id)) fields.push(s.id);
    }
  }
  if (fields.length === 0) continue;
  // Wings by type, each to the emptiest field, and for preference one the record gives that role.
  const perField = fields.map(() => 0);
  for (const [type, count] of splitByRole(country.id, planes)) {
    let left = count;
    while (left > 0) {
      const size = Math.min(airRules.wingSize, left);
      // A last handful of aircraft joins no wing: fewer than a quarter of a wing is left in store.
      if (size < airRules.wingSize / 4) break;
      const suited = fields.map((id, i) => i).filter((i) => knownFields.get(fields[i])?.roles.includes(type));
      const pool = suited.length > 0 ? suited : fields.map((id, i) => i);
      const pick = pool.reduce((best, i) => (perField[i] < perField[best] ? i : best));
      wings.push({ owner: country.id, type, planes: size, base: fields[pick] });
      perField[pick] += size;
      left -= size;
    }
  }
  fields.forEach((id, i) => airfields.push({ state: id, level: Math.min(airRules.maxAirfieldLevel, Math.ceil(perField[i] / airRules.planesPerAirfieldLevel) + 1), names: knownFields.get(id)?.names ?? [], basis: recorded ? 'airfields_1936.csv' : 'estimate' }));
  if (force) { country.aircraft = planes; country.aircraftBasis = force.basis; country.aircraftRoles = roleWeights.has(country.id) ? `on record (${roleWeights.get(country.id).measure})` : 'estimate'; }
}
airfields.sort((a, b) => (a.state < b.state ? -1 : 1));

// Intelligence services. Ratings judged from the record (see SOURCES.md); codes read at the
// start count down in days from 1 January 1936 to the date the record says they changed.
const START_MS = Date.UTC(1936, 0, 1);
const intel = [];
for (const row of readCsv('intelligence_1936.csv')) {
  if (!countries.some((c) => c.id === row.country_id)) { console.warn(`  Intelligence left out: ${row.country_id}`); continue; }
  const entry = { country: row.country_id, bureau: Number(row.bureau), counter: Number(row.counter), broken: [] };
  if (row.reads_codes_of && row.reads_until) {
    const [y, m, d] = row.reads_until.split('-').map(Number);
    entry.broken.push({ target: row.reads_codes_of, days: Math.round((Date.UTC(y, m - 1, d) - START_MS) / 86400000) });
  }
  intel.push(entry);
}
intel.sort((a, b) => (a.country < b.country ? -1 : 1));
// Politics (rule 7).
const START_ALARM_MILLI = 150; // Ethiopia invaded, German rearmament in the open, Japan in Manchuria: an estimate.
const SUBJECT_STATUS = new Set(['colony', 'protectorate', 'puppet', 'satellite', 'mandate', 'dependency', 'commonwealth']);
const IDEOLOGIES = ['democratic', 'fascist', 'communist', 'authoritarian'];
const onMap = new Set(countries.map((c) => c.id));
const dayOf = (text) => (text ? Math.round((Date.UTC(...text.split('-').map((n, i) => (i === 1 ? Number(n) - 1 : Number(n)))) - Date.UTC(1936, 0, 1)) / 86_400_000) : -1);
const overlords = new Map();
for (const row of readCsv('countries_1936.csv')) if (SUBJECT_STATUS.has(row.status) && row.overlord_id) overlords.set(row.country_id, row.overlord_id);
const politicsRows = new Map(readCsv('politics_1936.csv').map((r) => [r.country_id, r]));
const politicsCountries = [];
const startingPolitics = (id, row) => {
  const raw = IDEOLOGIES.map((i) => Number(row[i] || 0));
  const sum = raw.reduce((a, b) => a + b, 0) || 1;
  const popularity = Object.fromEntries(IDEOLOGIES.map((i, k) => [i, Math.round((raw[k] * 1000) / sum)]));
  const drift = 1000 - Object.values(popularity).reduce((a, b) => a + b, 0);
  popularity[row.government] += drift;
  if (Math.abs(sum - 100) > 0) console.warn(`  Politics of ${id} add up to ${sum}, scaled to 100`);
  return {
    country: id,
    ideology: row.government,
    headOfState: row.head_of_state,
    headOfGovernment: row.head_of_government,
    party: row.ruling_party,
    popularity,
    stabilityMilli: Number(row.stability) * 10,
    warSupportMilli: Number(row.war_support) * 10,
    laws: { conscription: row.conscription, economy: row.economy, trade: row.trade },
    nextElectionDay: row.government === 'democratic' && row.next_election ? dayOf(row.next_election) : -1,
  };
};
for (const country of countries) {
  const row = politicsRows.get(country.id);
  const overlord = overlords.get(country.id);
  let entry;
  if (row) entry = startingPolitics(country.id, row);
  else if (overlord && politicsRows.has(overlord)) {
    const lord = startingPolitics(overlord, politicsRows.get(overlord));
    entry = { country: country.id, ideology: lord.ideology, popularity: { ...Object.fromEntries(IDEOLOGIES.map((i) => [i, 0])), [lord.ideology]: 1000 }, stabilityMilli: 500, warSupportMilli: 100, laws: { conscription: 'volunteer', economy: 'civilian', trade: lord.laws.trade }, nextElectionDay: -1, headOfState: '', headOfGovernment: '', party: '' };
  } else continue;
  if (overlord && onMap.has(overlord)) entry.overlord = overlord;
  entry.populationThousands = country.populationThousands ?? 0;
  politicsCountries.push(entry);
}
const factions = [], pacts = [], wars = [];
for (const row of readCsv('treaties_1936.csv')) {
  const members = row.members.split(' ').filter((m) => onMap.has(m));
  if (row.kind === 'faction') factions.push({ name: row.name, leader: row.leader, members });
  else if (row.kind === 'pact') for (let i = 0; i < members.length; i++) for (let j = i + 1; j < members.length; j++) pacts.push([members[i], members[j]]);
  else if (row.kind === 'war' && members.length === 2) wars.push(row.leader === members[1] ? [members[1], members[0]] : [members[0], members[1]]);
}
const politics = { alarmMilli: START_ALARM_MILLI, countries: politicsCountries, factions, pacts, guarantees: [], wars };
// Fortifications on record, each in the state of the nearest province of its country; the highest level in a state counts.
const forts = new Map();
for (const row of readCsv('fortifications_1936.csv')) {
  const own = world.provinces.filter((p) => ownerOfState.get(p.state) === row.country_id);
  const at = own.length > 0 ? nearest(own, Number(row.lon), Number(row.lat)) : undefined;
  if (!at) { console.warn(`  Fortification left out: ${row.place}`); continue; }
  forts.set(at.state, Math.max(forts.get(at.state) ?? 0, Number(row.level)));
}
for (const s of states) if (forts.has(s.id)) s.forts = forts.get(s.id);

// Shipyards: one for every 45,000 gross tons of merchant ships launched in 1936 (merchant_fleet_1936.csv),
// and never fewer than its naval dockyards (navy bases of the highest level, which built warships),
// shared out over its naval bases, best first.
const GRT_PER_SHIPYARD = 45000;
const launched = new Map();
for (const row of readCsv('merchant_fleet_1936.csv')) launched.set(row.country_id, (launched.get(row.country_id) ?? 0) + Number(row.launched_1936_grt || 0));
const yardOwners = [...new Set([...launched.keys(), ...navalBases.map((b) => b.owner)])].sort();
for (const owner of yardOwners) {
  const grt = launched.get(owner) ?? 0;
  const bases = navalBases.filter((b) => b.owner === owner).sort((a, b) => b.level - a.level || a.province - b.province);
  const dockyards = bases.filter((b) => b.level >= navyRules.baseLevels.dockyard).length;
  const count = Math.max(grt > 0 ? 1 : 0, Math.round(grt / GRT_PER_SHIPYARD), dockyards);
  if (bases.length === 0 || count === 0) continue;
  for (let i = 0; i < count; i++) {
    const s = states.find((x) => x.id === stateOfProvince.get(bases[i % bases.length].province));
    if (s) s.shipyards = (s.shipyards ?? 0) + 1;
  }
}
// Shipyards take building slots like factories, so a state always has room for what it holds in 1936.
for (const s of states) s.slots = Math.max(s.slots, s.workshops + s.arsenals + (s.shipyards ?? 0));

// Fuel: each country starts with three months of its own crude oil output in store, and never
// less than 50,000 tonnes (an estimate: 1936 military fuel reserves are not compiled yet).
for (const c of countries) c.resourceStock = { oil: Math.max(50000, Math.round(((resourceOutput.get(c.id)?.oil ?? 0) * 1000) / 4)) };
// Aluminium, chromium, rubber and tungsten in store: three months of the country's own output, and
// half a year of what its Arsenals would use on a usual mix of lines (TYPICAL_DAILY tonnes each a day),
// standing for the stocks bought ahead of need (an estimate: 1936 stock figures are not compiled).
const TYPICAL_DAILY = { aluminium: 3, chromium: 3, rubber: 3, tungsten: 0.3 };
const TONNES_PER_UNIT = { aluminium: 1000, chromium: 1000, rubber: 1000, tungsten: 1 };
for (const c of countries) {
  for (const r of Object.keys(TYPICAL_DAILY)) {
    const stock = Math.round(((resourceOutput.get(c.id)?.[r] ?? 0) * TONNES_PER_UNIT[r]) / 4 + c.arsenals * TYPICAL_DAILY[r] * 180);
    if (stock > 0) c.resourceStock[r] = stock;
  }
}

// Equipment in store: a quarter of what the country's formations hold, standing for the reserve
// stocks armies kept after the Great War (an estimate until 1936 depot figures are compiled).
const STOCK_SHARE = 0.25;
const landRules = JSON.parse(readFileSync(join(ROOT, 'data', 'rules', 'land.json'), 'utf8'));
const held = new Map();
// A standard design's equipment is the sum of its battalions' and support companies'.
const kitOf = (formation) => {
  const design = landRules.standardFormations[formation];
  const kit = {};
  if (!design) return kit;
  for (const [table, counts] of [[landRules.battalions, design.battalions], [landRules.support, design.support]]) {
    for (const [part, n] of Object.entries(counts)) for (const [kind, each] of Object.entries(table[part].equipment)) kit[kind] = (kit[kind] ?? 0) + each * n;
  }
  return kit;
};
for (const u of units) {
  const kit = kitOf(u.formation);
  const mine = held.get(u.owner) ?? {};
  for (const [kind, n] of Object.entries(kit)) mine[kind] = (mine[kind] ?? 0) + n;
  held.set(u.owner, mine);
}
for (const c of countries) {
  const mine = held.get(c.id);
  if (!mine) continue;
  c.stockpile = Object.fromEntries(Object.entries(mine).sort().map(([kind, n]) => [kind, Math.round(n * STOCK_SHARE)]));
}

// People. Each country's 1936 total (League of Nations) is shared out over its states in the
// proportions of the regional census returns in population_regions.csv. A region with a point
// goes to the state nearest that point; a region with a list of states is spread over them by
// built-up land; rows sharing a group are scaled to the group's (total) row. Where the regions do not cover a whole country (a "(rest of country)" row), the
// rest of the total goes to the states no region reaches. A country with no regional returns is
// spread by built-up land (80%) and land area (20%): an estimate, marked so in the output.
// Births and deaths per 10,000 a year come from vital_rates_1936.csv; a country with no figure
// takes the rates usual for its income in the 1930s (an estimate, see RATES_BY_INCOME).
const RATES_BY_INCOME = [[5500, 170, 115], [3000, 220, 140], [1500, 300, 180], [0, 380, 240]]; // [income from, births, deaths]
const POP_AREA_SHARE = 0.2;
const vital = new Map();
for (const row of readCsv('vital_rates_1936.csv')) vital.set(row.country_id, { births: Math.round(Number(row.births_per_1000) * 10), deaths: Math.round(Number(row.deaths_per_1000) * 10), basis: row.source_id });
const regionRows = new Map();
for (const row of readCsv('population_regions.csv')) {
  if (!regionRows.has(row.country_id)) regionRows.set(row.country_id, []);
  regionRows.get(row.country_id).push(row);
}
const stateById = new Map(world.states.map((s) => [s.id, s]));
const areaOfState = new Map(world.states.map((s) => [s.id, s.provinces.reduce((sum, id) => sum + provinceArea.get(id), 0)]));
/** Largest-remainder split of a whole number by weights, ties by state ID. */
function apportion(total, ids, weights) {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (sum <= 0 || ids.length === 0) return ids.map(() => 0);
  const exact = weights.map((w) => (total * w) / sum);
  const given = exact.map(Math.floor);
  let left = total - given.reduce((a, b) => a + b, 0);
  const order = ids.map((_, i) => i).sort((a, b) => (exact[b] - given[b]) - (exact[a] - given[a]) || (ids[a] < ids[b] ? -1 : 1));
  for (let k = 0; left > 0; k++, left--) given[order[k % order.length]]++;
  return given;
}
const builtWeight = (list) => {
  const built = list.reduce((a, s) => a + stateById.get(s.id).builtUp, 0);
  const area = list.reduce((a, s) => a + areaOfState.get(s.id), 0) || 1;
  return list.map((s) => (built > 0 ? (1 - POP_AREA_SHARE) * stateById.get(s.id).builtUp / built : 0) + POP_AREA_SHARE * areaOfState.get(s.id) / area);
};
let censusStates = 0;
for (const country of countries) {
  const mine = states.filter((s) => s.owner === country.id);
  if (mine.length === 0) continue;
  const total = (country.populationThousands ?? 0) * 1000;
  const rows = regionRows.get(country.id) ?? [];
  const weight = new Map(mine.map((s) => [s.id, 0]));
  let partial = false;
  // Rows sharing a group are scaled to the group's own total row, where there is one.
  const groupScale = new Map();
  for (const row of rows) {
    if (row.region !== '(total)') continue;
    const sum = rows.filter((r) => r.group === row.group && r.region !== '(total)').reduce((a, r) => a + Number(r.population), 0);
    if (sum > 0) groupScale.set(row.group, Number(row.population) / sum);
  }
  for (const row of rows) {
    if (row.region === '(rest of country)') { partial = true; continue; }
    if (row.region === '(total)') continue;
    const people = Number(row.population) * (groupScale.get(row.group) ?? 1);
    if (row.states) {
      // "Name" spreads by built-up land; "Name*6" gives the state that many parts instead (an estimate).
      const parts = new Map(row.states.split(';').map((x) => { const [name, n] = x.split('*'); return [name, n ? Number(n) : 0]; }));
      const targets = mine.filter((s) => parts.has(stateById.get(s.id).name));
      if (targets.length === 0) throw new Error(`population_regions.csv: no state named ${row.states} in ${country.id}`);
      const fixed = targets.some((s) => parts.get(stateById.get(s.id).name) > 0);
      const w = fixed ? targets.map((s) => parts.get(stateById.get(s.id).name)) : builtWeight(targets);
      const wSum = w.reduce((a, b) => a + b, 0) || 1;
      for (let i = 0; i < w.length; i++) w[i] /= wSum;
      targets.forEach((s, i) => weight.set(s.id, weight.get(s.id) + people * w[i]));
    } else {
      const at = nearest(world.provinces.filter((p) => ownerOfState.get(p.state) === country.id), row.lon, row.lat);
      if (!at) throw new Error(`population_regions.csv: ${row.region} is off the map of ${country.id}`);
      weight.set(at.state, weight.get(at.state) + people);
    }
  }
  const covered = mine.filter((s) => weight.get(s.id) > 0);
  let people;
  if (rows.length === 0 || covered.length === 0) {
    people = apportion(total, mine.map((s) => s.id), builtWeight(mine));
  } else if (partial) {
    const inRows = Math.min(total, Math.round(covered.reduce((a, s) => a + weight.get(s.id), 0)));
    const rest = mine.filter((s) => weight.get(s.id) === 0);
    const a = apportion(inRows, covered.map((s) => s.id), covered.map((s) => weight.get(s.id)));
    const b = apportion(total - inRows, rest.map((s) => s.id), builtWeight(rest));
    const byId = new Map([...covered.map((s, i) => [s.id, a[i]]), ...rest.map((s, i) => [s.id, b[i]])]);
    people = mine.map((s) => byId.get(s.id));
  } else {
    // Regions cover the whole country. A state no region point reached gets a quarter of what its
    // built-up land would give it, so that no state is left empty by the placing of points.
    const empty = mine.filter((s) => weight.get(s.id) === 0);
    const census = covered.reduce((a, s) => a + weight.get(s.id), 0);
    if (empty.length > 0) {
      const w = builtWeight(mine);
      mine.forEach((s, i) => { if (weight.get(s.id) === 0) weight.set(s.id, (census * w[i]) / 4); });
      console.warn(`  ${country.id}: no census region falls in ${empty.map((s) => stateById.get(s.id).name).join(', ')}; given an estimate`);
    }
    people = apportion(total, mine.map((s) => s.id), mine.map((s) => weight.get(s.id)));
  }
  const rates = vital.get(country.id) ?? (() => {
    const [, births, deaths] = RATES_BY_INCOME.find(([from]) => (country.incomePerPersonUsd ?? 0) >= from);
    return { births, deaths, basis: 'estimate' };
  })();
  mine.forEach((s, i) => Object.assign(s, { population: people[i], births: rates.births, deaths: rates.deaths }));
  country.populationBasis = rows.length > 0 ? (partial ? 'census regions, part of the country' : 'census regions') : 'estimate';
  country.vitalRatesBasis = rates.basis;
  if (rows.length > 0) censusStates += covered.length;
}

// Raw materials where they are mined. A country's raw materials found in resource_sites_1936.csv
// are put in the state of each site (a share of the country's total, or an amount); what the sites
// leave over is spread by industry, as before. Bauxite sites place aluminium, chromite chromium.
const SITE_KINDS = { coal: 'coal', lignite: 'lignite', oil: 'oil', bauxite: 'bauxite', chromite: 'chromite', tungsten: 'tungsten', rubber: 'rubber' };
const siteRows = new Map();
for (const row of readCsv('resource_sites_1936.csv')) {
  if (!SITE_KINDS[row.resource]) { console.warn(`  Resource site of unknown kind left out: ${row.site}`); continue; }
  if (!siteRows.has(row.country_id)) siteRows.set(row.country_id, []);
  siteRows.get(row.country_id).push(row);
}
for (const [countryId, sites] of [...siteRows].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
  const mine = states.filter((s) => s.owner === countryId);
  const raw = rawByCountry.get(countryId);
  if (mine.length === 0 || !raw) continue;
  const industry = mine.map((s) => s.workshops + s.arsenals + 1);
  const kinds = [...new Set(sites.map((r) => r.resource))].sort();
  // Coal and lignite are placed together, as coal is one game resource.
  if (kinds.includes('coal') || kinds.includes('lignite')) for (const k of ['coal', 'lignite']) if (!kinds.includes(k)) kinds.push(k);
  const placed = {};
  for (const kind of kinds) {
    placed[kind] = mine.map(() => 0);
    let left = raw[kind] ?? 0;
    for (const row of sites.filter((r) => r.resource === kind)) {
      const amount = row.share_pct ? ((raw[kind] ?? 0) * Number(row.share_pct)) / 100 : Number(row.amount_kt);
      const at = nearest(world.provinces.filter((p) => ownerOfState.get(p.state) === countryId), row.lon, row.lat);
      if (!at) { console.warn(`  Resource site left out: ${row.site}`); continue; }
      const take = Math.min(left, amount);
      placed[kind][mine.findIndex((s) => s.id === at.state)] += take;
      left -= take;
    }
    const rest = apportion(Math.max(0, Math.round(left)), mine.map((s) => s.id), industry);
    rest.forEach((n, i) => { placed[kind][i] += n; });
  }
  const game = new Set(kinds.map((k) => ({ lignite: 'coal', bauxite: 'aluminium', chromite: 'chromium' })[k] ?? k));
  mine.forEach((s, i) => {
    const here = gameResources(Object.fromEntries(kinds.map((k) => [k, placed[k][i]])));
    for (const r of game) { if (here[r] > 0) s.resources[r] = here[r]; else delete s.resources[r]; }
  });
}
// The new raw materials in every state, for the save upgrade that brings them to games begun
// before they existed (src/sim/materials-1936.ts, read by the step to save version 22).
{
  const NEW = ['aluminium', 'chromium', 'rubber', 'tungsten'];
  const ground = {};
  for (const s of states) {
    const here = Object.fromEntries(NEW.filter((r) => s.resources[r] > 0).map((r) => [r, s.resources[r]]));
    if (Object.keys(here).length > 0) ground[s.id] = here;
  }
  const stocks = {};
  for (const c of countries) {
    const here = Object.fromEntries(NEW.filter((r) => c.resourceStock[r] > 0).map((r) => [r, c.resourceStock[r]]));
    if (Object.keys(here).length > 0) stocks[c.id] = here;
  }
  writeFileSync(join(ROOT, 'src', 'sim', 'materials-1936.ts'), `// Generated by tools/build-scenario.mjs from data/history. Do not edit by hand.
// Aluminium, chromium, rubber and tungsten in each state and in each country's store at the 1936
// start, for the upgrade of saves made before these raw materials were in the game (save version 22).
export const MATERIALS_1936: Record<string, Record<string, number>> = ${JSON.stringify(ground)};
export const MATERIAL_STOCKS_1936: Record<string, Record<string, number>> = ${JSON.stringify(stocks)};
`);
}
console.log(`People: ${censusStates} states from census regions; the rest estimated.`);

const out = {
  note: 'Generated by tools/build-scenario.mjs from data/history. Do not edit by hand.',
  start: '1936-01-01',
  method: {
    subsistenceUsd: SUBSISTENCE_USD,
    usdPerWorkshop: USD_PER_WORKSHOP,
    usd1990To2011: USD_1990_TO_2011,
    stateSplit: 'Within a country, by built-up land (modern extent) with 5% by land area. An estimate.',
    peopleSplit: 'Each country\'s 1936 total shared out by regional census returns (population_regions.csv); otherwise by built-up land (80%) and land area (20%), an estimate.',
    resourceSites: 'Raw materials placed at their mining districts where resource_sites_1936.csv has them; the rest spread by industry. Aluminium is the metal in mined bauxite (a quarter of its weight); tungsten is in tonnes of ore a year.',
  },
  countries,
  states,
  units,
  navalBases,
  ports,
  fleets,
  airfields,
  wings,
  intel,
  politics,
};
mkdirSync(join(ROOT, 'public', 'scenario'), { recursive: true });
// 7. Generals: commanders_1936.csv, in file order, each country's list taken in turn by its armies.
//    Skill is a game estimate (see SOURCES.md).
out.commanders = {};
for (const row of readCsv('commanders_1936.csv')) {
  (out.commanders[row.country_id] ??= []).push({ name: row.name, skill: Math.max(1, Math.min(5, Number(row.skill))) });
}
// 8. Admirals: admirals_1936.csv, in file order (most senior sea commander first). Skill is a game estimate.
out.admirals = {};
for (const row of readCsv('admirals_1936.csv')) {
  (out.admirals[row.country_id] ??= []).push({ name: row.name, skill: Math.max(1, Math.min(5, Number(row.skill))) });
}

writeFileSync(join(ROOT, 'public', 'scenario', '1936.json'), JSON.stringify(out));
const known = countries.filter((c) => c.populationThousands && c.incomePerPersonUsd);
console.log(`Politics: ${politicsCountries.length} governments (${politicsRows.size} on record), ${factions.length} faction(s), ${pacts.length} pacts, ${wars.length} war(s).`);
console.log(`Air: ${wings.length} wings on ${airfields.length} airfields.`);
console.log(`Scenario: ${countries.length} countries (${known.length} from historical figures), ${states.length} states, ${units.length} formations.`);
for (const id of ['USA', 'DEU', 'GBR', 'SUN', 'FRA', 'JPN', 'ITA', 'POL', 'CSK']) {
  const c = countries.find((x) => x.id === id);
  if (c) console.log(`  ${c.name}: ${c.workshops} Workshops, ${c.arsenals} Arsenals, ${c.formations} formations (${c.armyBasis})`);
}
