// Per-system figures from a computer-only game, month by month, for every country that holds land:
// what it has (stocks, read from the game state) and what it made and lost that month (flows,
// counted by the simulation's ledger and by watching the computer's orders). Written as CSV for a
// spreadsheet and as JSON for other tools.
import { RULES } from '../../src/game/setup';
import {
  LEDGER_KEYS,
  MILLI,
  dateFromHour,
  formationRule,
  setLedger,
  sortedIds,
  stabilityOf,
  supplyOf,
  supplyTable,
  warSupportOf,
  type GameSession,
  type GameState,
  type LandData,
  type Ledger,
} from '../../src/sim';

/** One country in one game month (30 days), named by the day it ends. Stocks are as it ends; flows are what happened during it. */
export type MetricRow = Record<string, string | number>;

/** The columns that are stocks, in order, with what each means. */
export const STOCK_COLUMNS: Record<string, string> = {
  states: 'States owned',
  population: 'People in owned states',
  workshops: 'Workshops',
  arsenals: 'Arsenals',
  shipyards: 'Shipyards',
  arsenalsWorking: 'Arsenals assigned to production lines',
  industryPercent: 'Arsenal output while raw materials run short, in percent (100 = full)',
  manpower: 'Men who can be called up now',
  recruitable: 'Men the country could call up in all',
  formations: 'Formations on the map',
  training: 'Formations in training',
  menInField: 'Men in formations on the map, at their present strength',
  strengthPercent: 'Average strength of formations, in percent',
  organisationPercent: 'Average organisation of formations, in percent',
  supplyPercent: 'Average supply of formations, in percent',
  equipmentInStore: 'All finished equipment in store',
  warships: 'Warships',
  convoys: 'Convoys',
  aircraft: 'Aircraft in wings',
  mandate: 'Mandate',
  stabilityPercent: 'Stability, in percent',
  warSupportPercent: 'War support, in percent',
  technologies: 'Technologies finished',
  enemies: 'Countries it is at war with',
  occupiedStates: 'Foreign states it holds in full',
  posture: "The computer's posture (build, prepare, war, defend)",
};

/** The columns that are flows over the month. Kinds of equipment and ship are summed here; the JSON keeps them apart. */
export const FLOW_COLUMNS: Record<string, string> = {
  equipmentMade: 'Equipment finished by the Arsenals',
  equipmentReplaced: 'Equipment taken from store to rebuild formations',
  menReplaced: 'Men taken from the pool to rebuild formations',
  strengthLost: 'Formation strength lost in land battles, in whole formations (1.0 = one formation wiped out)',
  battleHours: 'Hours formations spent fighting',
  formationsRaised: 'Formations put on the map',
  formationsLost: 'Formations taken off the map',
  provincesTaken: 'Provinces taken',
  planesLost: 'Aircraft lost',
  shipsSunk: 'Warships sunk',
  convoysSunk: 'Convoys sunk',
  orders: "Orders the computer gave (accepted ones)",
  ordersRefused: 'Orders the game refused',
};

class Counter implements Ledger {
  totals = new Map<string, Record<string, number>>();
  add(key: string, country: string, amount: number): void {
    let row = this.totals.get(country);
    if (!row) this.totals.set(country, (row = {}));
    row[key] = (row[key] ?? 0) + amount;
  }
  take(): Map<string, Record<string, number>> {
    const out = this.totals;
    this.totals = new Map();
    return out;
  }
}

export interface MetricsOptions {
  /** Only these countries (all that hold land when left out). */
  countries?: string[];
}

/**
 * Watches one game. Call `start` before playing, `sample` at the end of every month, `stop` at the end.
 * Only one recorder can watch at a time: the simulation has one ledger.
 */
export class MetricsRecorder {
  rows: MetricRow[] = [];
  /** Flows by kind, which the CSV sums: country, then month, then ledger key. */
  detail: Record<string, Record<string, Record<string, number>>> = {};
  /** The computer's orders by kind: country, then month, then command type. */
  orders: Record<string, Record<string, Record<string, number>>> = {};
  private counter = new Counter();
  private month: Map<string, { ok: Record<string, number>; refused: number }> = new Map();

  constructor(readonly session: GameSession, readonly land: LandData, readonly seed: number, readonly options: MetricsOptions = {}) {}

  start(): void {
    setLedger(this.counter);
    this.session.onCommand = (command, ok) => {
      const country = (command as { country?: string }).country ?? '';
      let seen = this.month.get(country);
      if (!seen) this.month.set(country, (seen = { ok: {}, refused: 0 }));
      if (ok) seen.ok[command.type] = (seen.ok[command.type] ?? 0) + 1;
      else seen.refused++;
    };
  }

  stop(): void {
    setLedger(null);
    this.session.onCommand = undefined;
  }

  /** Writes down the month that has just ended. */
  sample(): void {
    const state = this.session.state;
    const d = dateFromHour(state.hour);
    const month = `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`;
    const stocks = measure(state, this.land);
    const flows = this.counter.take();
    const want = this.options.countries ? new Set(this.options.countries) : null;
    for (const id of sortedIds(state.countries)) {
      const stock = stocks.get(id);
      if (!stock || (want && !want.has(id))) continue;
      const flow = flows.get(id) ?? {};
      const seen = this.month.get(id) ?? { ok: {}, refused: 0 };
      const sumOf = (prefix: string, skip?: string) => Object.keys(flow).reduce((n, k) => (k.startsWith(prefix) && k !== skip ? n + flow[k]! : n), 0);
      const row: MetricRow = { seed: this.seed, date: month, country: id, ...stock };
      row.equipmentMade = sumOf('made.');
      row.equipmentReplaced = sumOf('replaced.', 'replaced.men');
      row.menReplaced = flow['replaced.men'] ?? 0;
      row.strengthLost = Math.round((flow['battle.strength'] ?? 0) / 10) / 100;
      row.battleHours = flow['battle.hours'] ?? 0;
      row.formationsRaised = flow['formations.raised'] ?? 0;
      row.formationsLost = flow['formations.lost'] ?? 0;
      row.provincesTaken = flow['provinces.taken'] ?? 0;
      row.planesLost = flow['planes.lost'] ?? 0;
      row.shipsSunk = sumOf('ships.sunk.');
      row.convoysSunk = flow['convoys.sunk'] ?? 0;
      row.orders = Object.values(seen.ok).reduce((n, x) => n + x, 0);
      row.ordersRefused = seen.refused;
      this.rows.push(row);
      if (Object.keys(flow).length > 0) ((this.detail[id] ??= {})[month] = flow);
      if (Object.keys(seen.ok).length > 0) ((this.orders[id] ??= {})[month] = seen.ok);
    }
    this.month = new Map();
  }
}

/** The stock columns for every country that owns a state. */
export function measure(state: GameState, land: LandData): Map<string, Record<string, string | number>> {
  const out = new Map<string, Record<string, number | string>>();
  const blank = (): Record<string, number | string> => Object.fromEntries(Object.keys(STOCK_COLUMNS).map((k) => [k, 0]));
  for (const id of sortedIds(state.states)) {
    const s = state.states[id]!;
    let row = out.get(s.owner);
    if (!row) out.set(s.owner, (row = blank()));
    (row.states as number)++;
    (row.population as number) += s.population;
    (row.workshops as number) += s.workshops;
    (row.arsenals as number) += s.arsenals;
    (row.shipyards as number) += s.shipyards ?? 0;
  }
  for (const id in state.occupation) {
    const o = state.occupation[id]!;
    const row = out.get(o.occupier);
    if (row && !o.annexed && state.states[id]?.owner !== o.occupier) (row.occupiedStates as number)++;
  }
  const army = new Map<string, { n: number; strength: number; organisation: number; supply: number; men: number }>();
  const unitIds = Object.keys(state.units);
  if (unitIds.length > 0) {
    const table = supplyTable(state, land);
    for (const id of unitIds) {
      const u = state.units[id]!;
      let a = army.get(u.owner);
      if (!a) army.set(u.owner, (a = { n: 0, strength: 0, organisation: 0, supply: 0, men: 0 }));
      a.n++;
      a.strength += u.strengthMilli;
      a.organisation += u.organisationMilli;
      a.supply += supplyOf(table, land, u);
      a.men += Math.round(((formationMen(state, land, u.formation)) * u.strengthMilli) / MILLI);
    }
  }
  const warships = new Map<string, number>();
  for (const id in state.fleets) {
    const f = state.fleets[id]!;
    let n = 0;
    for (const kind in f.ships) n += f.ships[kind]!;
    warships.set(f.owner, (warships.get(f.owner) ?? 0) + n);
  }
  const aircraft = new Map<string, number>();
  for (const id in state.wings) aircraft.set(state.wings[id]!.owner, (aircraft.get(state.wings[id]!.owner) ?? 0) + state.wings[id]!.planes);
  const enemies = new Map<string, number>();
  for (const war of state.wars) for (const side of war.split('|')) enemies.set(side, (enemies.get(side) ?? 0) + 1);
  for (const [id, row] of out) {
    const c = state.countries[id];
    if (!c) continue;
    const a = army.get(id);
    row.arsenalsWorking = c.production.reduce((n, l) => n + l.arsenals, 0);
    row.industryPercent = Math.round((c.industryMilli ?? MILLI) / 10);
    row.manpower = c.manpower;
    row.recruitable = c.recruitable;
    row.formations = a?.n ?? 0;
    row.training = c.training.length;
    row.menInField = a?.men ?? 0;
    row.strengthPercent = a ? Math.round(a.strength / a.n / 10) : 0;
    row.organisationPercent = a ? Math.round(a.organisation / a.n / 10) : 0;
    row.supplyPercent = a ? Math.round(a.supply / a.n / 10) : 0;
    row.equipmentInStore = Object.values(c.stockpile).reduce((n, x) => n + x, 0);
    row.warships = warships.get(id) ?? 0;
    row.convoys = c.convoys;
    row.aircraft = aircraft.get(id) ?? 0;
    row.mandate = Math.round(c.mandateMilli / MILLI);
    if (RULES.politics && state.politics[id]) {
      row.stabilityPercent = Math.round(stabilityOf(state, RULES.politics, id).totalMilli / 10);
      row.warSupportPercent = Math.round(warSupportOf(state, RULES.politics, id).totalMilli / 10);
    }
    row.technologies = c.research.done.length;
    row.enemies = enemies.get(id) ?? 0;
    row.posture = state.strategy?.[id]?.posture ?? '';
  }
  return out;
}

const formationMen = (state: GameState, land: LandData, formation: string) => formationRule(state, land, formation)?.men ?? 0;

export const METRIC_COLUMNS = ['seed', 'date', 'country', ...Object.keys(STOCK_COLUMNS), ...Object.keys(FLOW_COLUMNS)];

/** What every column means, for the top of a report. */
export function columnGuide(): string[] {
  const lines = ['| Column | Meaning |', '|---|---|'];
  for (const [k, v] of Object.entries(STOCK_COLUMNS)) lines.push(`| ${k} | ${v} (at the end of the month) |`);
  for (const [k, v] of Object.entries(FLOW_COLUMNS)) lines.push(`| ${k} | ${v} (during the month) |`);
  return lines;
}

export { LEDGER_KEYS };
