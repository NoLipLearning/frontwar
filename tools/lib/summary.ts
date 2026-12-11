// Turns the month-by-month metrics of several games into a flat list of named figures (averaged
// over the games), prints them as tables, and compares two such lists: the kept baseline against
// a new run, so a change to the rules shows up as "this figure moved by that much".
import type { MetricRow } from './metrics';
import type { LabResult } from './battle-lab';

/** Named figures, such as "DEU.1939.formations": 142. */
export type Figures = Record<string, number>;

/** Stocks shown at each year's end and flows summed over each year, in table order. */
export const YEAR_STOCKS = ['workshops', 'arsenals', 'formations', 'menInField', 'manpower', 'equipmentInStore', 'aircraft', 'warships', 'convoys', 'technologies', 'stabilityPercent', 'warSupportPercent', 'supplyPercent'] as const;
export const YEAR_FLOWS = ['equipmentMade', 'equipmentReplaced', 'strengthLost', 'formationsRaised', 'formationsLost', 'provincesTaken', 'planesLost', 'shipsSunk', 'convoysSunk'] as const;

const HEAD: Record<string, string> = {
  workshops: 'Workshops', arsenals: 'Arsenals', formations: 'Formations', menInField: 'Men in the field', manpower: 'Manpower', equipmentInStore: 'Equipment in store', aircraft: 'Aircraft', warships: 'Warships', convoys: 'Convoys', technologies: 'Techs', stabilityPercent: 'Stability %', warSupportPercent: 'War support %', supplyPercent: 'Supply %',
  equipmentMade: 'Equipment made', equipmentReplaced: 'Equipment to the front', strengthLost: 'Formations\' worth lost in battle', formationsRaised: 'Formations raised', formationsLost: 'Formations lost', provincesTaken: 'Provinces taken', planesLost: 'Aircraft lost', shipsSunk: 'Warships sunk', convoysSunk: 'Convoys sunk',
};

/** Year-end stocks and yearly flows for each listed country, averaged over the games. A game is the rows of one seed. */
export function figuresFromRows(rows: ReadonlyArray<MetricRow>, countries: ReadonlyArray<string>): Figures {
  const seeds = [...new Set(rows.map((r) => r.seed as number))];
  const sums: Figures = {};
  const want = new Set(countries);
  for (const seed of seeds) {
    // The last sample of each year gives the stocks; every sample adds to the year's flows.
    const last = new Map<string, MetricRow>();
    for (const r of rows) {
      if (r.seed !== seed || !want.has(r.country as string)) continue;
      // A period is counted to the year it mostly lay in: one that ends in early January belongs to the year before.
      const [y, m, d] = String(r.date).split('-').map(Number) as [number, number, number];
      const year = m === 1 && d <= 15 ? y - 1 : y;
      const key = `${r.country}.${year}`;
      last.set(key, r);
      for (const f of YEAR_FLOWS) sums[`${key}.${f}`] = (sums[`${key}.${f}`] ?? 0) + (r[f] as number);
    }
    for (const [key, r] of last) for (const s of YEAR_STOCKS) sums[`${key}.${s}`] = (sums[`${key}.${s}`] ?? 0) + (r[s] as number);
  }
  const out: Figures = {};
  for (const key of Object.keys(sums).sort()) out[key] = Math.round((sums[key]! / Math.max(1, seeds.length)) * 100) / 100;
  return out;
}

/** The battle lab's results as figures: the attackers' share of wins, how long it took and what it cost. */
export function figuresFromBattles(results: ReadonlyArray<LabResult>): Figures {
  const out: Figures = {};
  for (const r of results) {
    out[`battle.${r.scenario.id}.attackerWinPercent`] = Math.round(r.winShare * 1000) / 10;
    out[`battle.${r.scenario.id}.hours`] = Math.round(r.hours.median);
    out[`battle.${r.scenario.id}.attackerLossPercent`] = Math.round(r.attackerLoss.mean * 1000) / 10;
    out[`battle.${r.scenario.id}.defenderLossPercent`] = Math.round(r.defenderLoss.mean * 1000) / 10;
  }
  return out;
}

const show = (n: number | undefined) => (n === undefined ? '' : Math.abs(n) >= 1000 ? Math.round(n).toLocaleString('en-GB') : String(Math.round(n * 10) / 10));

/** Two tables per country, a row per year: what it had at the year's end, and what it made and lost during the year. */
export function countryTables(figures: Figures, countries: ReadonlyArray<string>, names: Record<string, string>): string[] {
  const lines: string[] = [];
  for (const id of countries) {
    const years = [...new Set(Object.keys(figures).filter((k) => k.startsWith(`${id}.`)).map((k) => Number(k.split('.')[1])))].sort();
    if (years.length === 0) continue;
    lines.push(`### ${names[id] ?? id}`, '');
    for (const [title, columns] of [['At the end of the year', YEAR_STOCKS], ['During the year', YEAR_FLOWS]] as const) {
      lines.push(`${title}:`, '', `| Year | ${columns.map((c) => HEAD[c]).join(' | ')} |`, `|---|${columns.map(() => '---').join('|')}|`);
      for (const y of years) lines.push(`| ${y} | ${columns.map((c) => show(figures[`${id}.${y}.${c}`])).join(' | ')} |`);
      lines.push('');
    }
  }
  return lines;
}

/** Figures that look odd enough to deserve a look. Hints for a person, never a verdict. */
export function worthALook(figures: Figures, countries: ReadonlyArray<string>, names: Record<string, string>): string[] {
  const notes: string[] = [];
  for (const id of countries) {
    const years = [...new Set(Object.keys(figures).filter((k) => k.startsWith(`${id}.`)).map((k) => Number(k.split('.')[1])))].sort();
    const name = names[id] ?? id;
    for (const y of years) {
      const f = (key: string) => figures[`${id}.${y}.${key}`] ?? 0;
      if (f('planesLost') >= 200 && f('planesLost') >= 2 * f('aircraft')) notes.push(`${name} lost ${show(f('planesLost'))} aircraft in ${y} and ended the year with ${show(f('aircraft'))}: its air force was all but wiped out.`);
      if (f('shipsSunk') >= 10 && f('shipsSunk') >= f('warships')) notes.push(`${name} had ${show(f('shipsSunk'))} warships sunk in ${y} and ended the year with ${show(f('warships'))}: its navy was all but wiped out.`);
      if (f('formations') >= 10 && f('supplyPercent') < 60) notes.push(`${name}'s formations averaged ${show(f('supplyPercent'))}% supply at the end of ${y}.`);
      if (f('formations') >= 10 && f('manpower') < f('menInField') / 20) notes.push(`${name} ended ${y} with ${show(f('manpower'))} men left to call up for ${show(f('menInField'))} in the field: it cannot replace losses.`);
      if (f('formationsLost') >= 10 && f('formationsLost') >= f('formations')) notes.push(`${name} lost ${show(f('formationsLost'))} formations in ${y} and ended it with ${show(f('formations'))}.`);
      if (f('strengthLost') >= 5 && f('equipmentReplaced') === 0) notes.push(`${name} lost ${show(f('strengthLost'))} formations' worth of strength in battle in ${y} but sent no equipment to the front.`);
      if (f('formations') >= 10 && f('stabilityPercent') < 30) notes.push(`${name}'s stability was ${show(f('stabilityPercent'))}% at the end of ${y}.`);
    }
  }
  return notes;
}

export interface FigureChange {
  key: string;
  before: number | undefined;
  after: number | undefined;
  /** Change as a share of the old figure; Infinity when the old one was zero or missing. */
  share: number;
}

/**
 * The figures that moved, biggest change first. A figure counts as moved when it changed by at
 * least `minShare` of its old value and by at least `minStep` in its own unit, so small numbers
 * wobbling by one do not fill the list.
 */
export function compareFigures(before: Figures, after: Figures, minShare = 0.1, minStep = 2): FigureChange[] {
  const changes: FigureChange[] = [];
  for (const key of [...new Set([...Object.keys(before), ...Object.keys(after)])].sort()) {
    const b = before[key], a = after[key];
    if (b === a) continue;
    if (b === undefined || a === undefined) { changes.push({ key, before: b, after: a, share: Infinity }); continue; }
    const step = Math.abs(a - b);
    const share = b === 0 ? Infinity : step / Math.abs(b);
    if (step >= minStep && share >= minShare) changes.push({ key, before: b, after: a, share });
  }
  return changes.sort((x, y) => y.share - x.share || (x.key < y.key ? -1 : 1));
}

/** A figure's key in words: "Germany, 1939: formations". */
export function figureName(key: string, names: Record<string, string>): string {
  const [a, b, c] = key.split('.');
  if (a === 'battle') return `Battle "${b}": ${c === 'attackerWinPercent' ? 'attackers win %' : c === 'hours' ? 'hours' : c === 'attackerLossPercent' ? 'attackers\' loss %' : 'defenders\' loss %'}`;
  if (a === 'league') return b === 'score' ? 'League: history score %' : `League yardstick "${b}": games met`;
  return `${names[a!] ?? a}, ${b}: ${HEAD[c!] ?? c}`;
}

export function changeTable(changes: ReadonlyArray<FigureChange>, names: Record<string, string>, most = 60): string[] {
  if (changes.length === 0) return ['Nothing moved beyond the noise threshold.'];
  const lines = ['| Figure | Before | Now | Change |', '|---|---|---|---|'];
  for (const c of changes.slice(0, most)) {
    const pct = c.before === undefined ? 'new' : c.after === undefined ? 'gone' : Number.isFinite(c.share) ? `${c.after > c.before ? '+' : '-'}${Math.round(c.share * 100)}%` : 'from zero';
    lines.push(`| ${figureName(c.key, names)} | ${show(c.before)} | ${show(c.after)} | ${pct} |`);
  }
  if (changes.length > most) lines.push('', `...and ${changes.length - most} smaller changes (all of them are in the JSON file).`);
  return lines;
}
