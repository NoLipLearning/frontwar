// The battle lab: fights chosen battles many times with different dice and reports who wins how
// often, how long it takes and what it costs, with the causes of each side's strength.
//
//   npm run battle                                   the standard battles in data/lab/battles.json
//   npm run battle -- --only inf-3v1-river,inf-3v1-plains --runs 500
//   npm run battle -- --attacker DEU:armour=2,infantry=4 --defender FRA:infantry=3 --terrain hills --river 1 --forts 2
//       (also --weather mud|snow, --dug 5, --from 3, --infrastructure 2, and per side :strength=50 :experience=80 :tech=1940,
//        for example --attacker DEU:infantry=3:experience=80)
//   npm run battle -- --attacker DEU:infantry=1 --defender FRA:infantry=1 --sweep attackers=1,2,3,4,5,6
//       sweeps one thing: attackers, defenders, terrain, river, forts, weather, dug, from, strength, experience, tech
//   npm run battle -- --matrix                       how many of each design it takes to beat one of each (add --terrain hills)
//
// Writes reports/battle-lab.md, .csv and .json. Options: --runs 100 --seed 1 --out reports
import { LAND_RULES } from '../src/game/setup';
import { fightMany, type LabResult, type LabScenario, type LabSide } from './lib/battle-lab';
import { battleCsvRows, battleTable, openingLines, senseChecks, type LabBook } from './lib/battle-report';
import { toCsv } from './lib/numbers';
import { Args, loadWorld, readJson, writeReport, type World } from './lib/world';

/** A side from text such as `DEU:infantry=3,armour=1:experience=80:tech=1940`. */
export function parseSide(text: string): LabSide {
  const [country, formations, ...rest] = text.split(':');
  if (!country || !formations) throw new Error(`A side is written like DEU:infantry=3,armour=1 (got "${text}")`);
  const side: LabSide = { country, formations: {} };
  for (const part of formations.split(',')) {
    const [design, n] = part.split('=');
    const count = n === undefined ? 1 : Number(n);
    if (!design || !Number.isInteger(count) || count < 1) throw new Error(`Formations are written like infantry=3 (got "${part}")`);
    side.formations[design] = count;
  }
  for (const part of rest) {
    const [key, value] = part.split('=');
    const n = Number(value);
    if (key === 'strength') side.strengthPercent = n;
    else if (key === 'organisation') side.organisationPercent = n;
    else if (key === 'experience') side.experiencePercent = n;
    else if (key === 'tech') side.techYear = n;
    else throw new Error(`Unknown setting "${key}" for a side (use strength, organisation, experience or tech)`);
  }
  return side;
}

const setAll = (side: LabSide, n: number): LabSide => ({ ...side, formations: Object.fromEntries(Object.keys(side.formations).map((k) => [k, n])) });

/** The scenario with one thing changed, for a sweep. */
export function vary(base: LabScenario, key: string, value: string): LabScenario {
  const n = Number(value);
  const s: LabScenario = { ...base, id: `${base.id}-${key}-${value}`, name: `${base.name}: ${key} ${value}` };
  if (key === 'attackers') s.attacker = setAll(base.attacker, n);
  else if (key === 'defenders') s.defender = setAll(base.defender, n);
  else if (key === 'terrain') s.terrain = value;
  else if (key === 'river') s.river = n as 0 | 1 | 2;
  else if (key === 'forts') s.forts = n;
  else if (key === 'weather') s.weather = value as LabScenario['weather'];
  else if (key === 'dug') s.dugInDays = n;
  else if (key === 'from') s.attackFrom = n;
  else if (key === 'strength') s.attacker = { ...base.attacker, strengthPercent: n };
  else if (key === 'experience') s.attacker = { ...base.attacker, experiencePercent: n };
  else if (key === 'tech') s.attacker = { ...base.attacker, techYear: n };
  else throw new Error(`Cannot sweep "${key}". Use attackers, defenders, terrain, river, forts, weather, dug, from, strength, experience or tech.`);
  return s;
}

/** The fewest formations of each design that beat one defending formation of each design more often than not, up to `most`. */
export function breakEven(world: World, terrain: string, runs: number, seed: number, most = 8): { designs: string[]; needed: Record<string, Record<string, number | null>> } {
  const designs = Object.keys(LAND_RULES.standardFormations).sort();
  const needed: Record<string, Record<string, number | null>> = {};
  for (const a of designs) {
    needed[a] = {};
    for (const d of designs) {
      let found: number | null = null;
      for (let n = 1; n <= most && found === null; n++) {
        const r = fightMany(world, { id: 'm', name: 'm', terrain, attacker: { country: 'DEU', formations: { [a]: n } }, defender: { country: 'FRA', formations: { [d]: 1 } } }, runs, seed);
        if (r.winShare > 0.5) found = n;
      }
      needed[a]![d] = found;
    }
  }
  return { designs, needed };
}

export async function main(argv: string[]): Promise<number> {
  const args = new Args(argv);
  const runs = args.whole('runs', 100), seed = args.whole('seed', 1), out = args.text('out', 'reports');
  const world = loadWorld();
  const began = performance.now();

  if (args.flag('matrix')) {
    const terrain = args.text('terrain', 'plains');
    const { designs, needed } = breakEven(world, terrain, Math.min(runs, 30), seed);
    const lines = ['# Battle lab: how many it takes', '', `The fewest formations of the design in each row that beat ONE defending formation of the design in each column more often than not, on ${terrain}, both sides fresh, 1936 weapons. "9+" means eight were not enough. A row of small numbers is a strong attacker; a column of big numbers is a strong defender.`, '', `| Attackers \\ Defender | ${designs.join(' | ')} |`, `|---|${designs.map(() => '---').join('|')}|`];
    for (const a of designs) lines.push(`| **${a}** | ${designs.map((d) => needed[a]![d] ?? '9+').join(' | ')} |`);
    lines.push('');
    const path = writeReport(out, `battle-matrix-${terrain}.md`, lines.join('\n'));
    writeReport(out, `battle-matrix-${terrain}.json`, JSON.stringify({ terrain, needed }, null, 1));
    console.log(lines.slice(4).join('\n'));
    console.log(`Report: ${path} (${((performance.now() - began) / 1000).toFixed(0)} s)`);
    return 0;
  }

  const book = readJson('data/lab/battles.json') as LabBook;
  let scenarios: LabScenario[];
  const custom = args.text('attacker', '') !== '' || args.text('defender', '') !== '';
  if (custom) {
    const river = args.whole('river', 0, 0), forts = args.whole('forts', 0, 0), dug = args.whole('dug', 0, 0), from = args.whole('from', 1);
    const weather = args.text('weather', 'clear') as LabScenario['weather'];
    const base: LabScenario = { id: 'custom', name: 'Custom battle', terrain: args.text('terrain', 'plains'), attacker: parseSide(args.text('attacker', 'DEU:infantry=3')), defender: parseSide(args.text('defender', 'FRA:infantry=1')) };
    if (river) base.river = river as 1 | 2;
    if (forts) base.forts = forts;
    if (dug) base.dugInDays = dug;
    if (from > 1) base.attackFrom = from;
    if (weather !== 'clear') base.weather = weather;
    if (args.text('infrastructure', '') !== '') base.infrastructure = args.whole('infrastructure', 0, 0);
    scenarios = [base];
  } else {
    const only = args.text('only', '');
    scenarios = only ? only.split(',').map((id) => { const s = book.battles.find((b) => b.id === id); if (!s) throw new Error(`No standard battle "${id}" in data/lab/battles.json`); return s; }) : book.battles;
  }
  const sweep = args.text('sweep', '');
  if (sweep) {
    const [key, values] = sweep.split('=');
    if (!key || !values) throw new Error('A sweep is written like --sweep forts=0,1,2,3');
    scenarios = scenarios.flatMap((s) => values.split(',').map((v) => vary(s, key, v)));
  }

  const results: LabResult[] = scenarios.map((s) => fightMany(world, s, runs, seed));
  const checks = custom || sweep ? [] : senseChecks(book, results);
  const failed = checks.filter((c) => !c.holds);
  const lines = ['# Battle lab', '', `${results.length} battle(s), each fought ${runs} times with different dice (seeds ${seed} to ${seed + runs - 1}), by the game's own rules on real ground chosen to fit. Nothing else is in the world: no air force, no generals, no allies.`, ''];
  lines.push('How to read it: **Attackers win** is their share of wins, with the range the true share most likely lies in. **Margin** says how it went for the attackers: +60% means they won with 60% of their organisation left, -60% that the defenders held with 60% left, near 0 that it was close. **Hours** is the usual length, with the range most runs fell in. Losses are shares of the strength each side started with.', '');
  lines.push(...battleTable(results), '');
  if (checks.length > 0) {
    lines.push('## Sense checks', '', failed.length === 0 ? `All ${checks.length} hold: every rule pushes the way it should.` : `**${failed.length} of ${checks.length} do not hold.** These are not balance opinions: each says which way a rule must push.`, '');
    for (const c of failed) lines.push(`- **Does not hold:** ${c.text}`);
    if (failed.length > 0) lines.push('');
    for (const c of checks.filter((x) => x.holds)) lines.push(`- Holds: ${c.text}`);
    lines.push('');
  }
  lines.push('## Why: the first hour of each battle', '');
  for (const r of results) lines.push(`### ${r.scenario.name}`, '', ...openingLines(r), '');
  const path = writeReport(out, 'battle-lab.md', lines.join('\n'));
  writeReport(out, 'battle-lab.csv', toCsv(battleCsvRows(results)));
  writeReport(out, 'battle-lab.json', JSON.stringify(results.map((r) => ({ ...r, runs: r.runs.map((x) => [x.seed, x.winner, x.hours, Math.round(x.margin * 1000)]) })), null, 1));
  for (const r of results) console.log(`${r.scenario.name}: attackers win ${Math.round(r.winShare * 100)}%, margin ${Math.round(r.margin * 100)}%, ${Math.round(r.hours.median)} hours`);
  if (checks.length > 0) console.log(failed.length === 0 ? `\nAll ${checks.length} sense checks hold.` : `\n${failed.length} of ${checks.length} sense checks do not hold:\n${failed.map((c) => `  - ${c.text}`).join('\n')}`);
  console.log(`Report: ${path} (${((performance.now() - began) / 1000).toFixed(0)} s)`);
  return 0;
}
