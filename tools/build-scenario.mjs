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
// 4. A tenth of each country's industry starts as Arsenals, placed in its most
//    industrial states. This is a placeholder, the same for every country.
//
// 5. Armies. A country's army personnel (League of Nations Armaments Year-Book 1936, as
//    reported in the press) is divided by the size of one division to give its number
//    of formations. Where only a total for all services is known, 85% is taken as army.
//    Where there is no figure at all, 0.4% of the population is assumed to be under
//    arms, capped at 30 formations, and the country is marked as an estimate. Armoured
//    formations come from data/history/formations_1936.csv; the rest are infantry.
//    Formations are spread over a country's states in proportion to industry.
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
const resourceOutput = new Map();
for (const row of readCsv('resources_1936.csv')) {
  if (row.region !== '') continue;
  const out = {
    coal: Math.round(Number(row.coal_kt || 0) + Number(row.lignite_kt || 0) * LIGNITE_AS_COAL),
    oil: Math.round(Number(row.crude_oil_kt || 0)),
    steel: Math.round(Number(row.steel_kt || 0)),
  };
  resourceOutput.set(row.country_id, out);
}

const tier = (usd) => (usd >= 5500 ? 4 : usd >= 3000 ? 3 : usd >= 1500 ? 2 : 1);

const statesOf = new Map();
for (const s of world.states) {
  if (!statesOf.has(s.country)) statesOf.set(s.country, []);
  statesOf.get(s.country).push(s);
}
const provinceArea = new Map(world.provinces.map((p) => [p.id, p.area]));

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
    workshops: workshops - (workshops >= 5 ? Math.round(workshops * ARSENAL_SHARE) : 0),
    arsenals: workshops >= 5 ? Math.round(workshops * ARSENAL_SHARE) : 0,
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
  let arsenalsLeft = workshops >= 5 ? Math.round(workshops * ARSENAL_SHARE) : 0;
  const arsenals = given.map(() => 0);
  while (arsenalsLeft > 0) {
    let best = 0;
    for (let i = 1; i < given.length; i++) {
      if (given[i] - arsenals[i] * 9 > given[best] - arsenals[best] * 9) best = i;
    }
    if (given[best] <= 0) break;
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

const out = {
  note: 'Generated by tools/build-scenario.mjs from data/history. Do not edit by hand.',
  start: '1936-01-01',
  method: {
    subsistenceUsd: SUBSISTENCE_USD,
    usdPerWorkshop: USD_PER_WORKSHOP,
    usd1990To2011: USD_1990_TO_2011,
    stateSplit: 'Within a country, by built-up land (modern extent) with 5% by land area. An estimate.',
  },
  countries,
  states,
  units,
};
mkdirSync(join(ROOT, 'public', 'scenario'), { recursive: true });
writeFileSync(join(ROOT, 'public', 'scenario', '1936.json'), JSON.stringify(out));
const known = countries.filter((c) => c.populationThousands && c.incomePerPersonUsd);
console.log(`Scenario: ${countries.length} countries (${known.length} from historical figures), ${states.length} states, ${units.length} formations.`);
for (const id of ['USA', 'DEU', 'GBR', 'SUN', 'FRA', 'JPN', 'ITA', 'POL', 'CSK']) {
  const c = countries.find((x) => x.id === id);
  if (c) console.log(`  ${c.name}: ${c.workshops} Workshops, ${c.arsenals} Arsenals, ${c.formations} formations (${c.armyBasis})`);
}
