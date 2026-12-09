import { MILLI, sortedIds, type CountryId, type GameState, type StateId } from './state';

/** Things that can be built in a state. Shipyards arrive with the navy. */
export const BUILDINGS = ['workshop', 'arsenal', 'infrastructure'] as const;
export type Building = (typeof BUILDINGS)[number];

/** Balance numbers, loaded from data/rules/economy.json. */
export interface EconomyRules {
  /** Share of Workshops kept busy serving the population, in thousandths. */
  civilianNeedsMilli: number;
  /** Construction work one Workshop does per day, in thousandths. */
  workshopOutputDailyMilli: number;
  maxWorkshopsPerProject: number;
  maxQueueLength: number;
  /** Extra construction speed per infrastructure level in the state, in thousandths. */
  infrastructureSpeedBonusMilli: number;
  buildings: Record<Building, { costMilli: number; usesSlot: boolean; maxLevel: number }>;
  /** Production work one Arsenal does per day at full efficiency, in thousandths. */
  arsenalOutputDailyMilli: number;
  maxProductionLines: number;
  /** A new line, or Arsenals new to a line, start at this efficiency (thousandths). */
  lineEfficiencyStartMilli: number;
  lineEfficiencyCapMilli: number;
  /** Each day a line closes this share (thousandths) of its gap to the cap. */
  lineEfficiencyGainMilli: number;
  /** What can be produced, and the work one item takes, in thousandths. */
  equipment: Record<EquipmentId, { costMilli: number }>;
}

export type EquipmentId = string;

/** Arsenals making one kind of equipment. They get better at it the longer they keep at it. */
export interface ProductionLine {
  equipment: EquipmentId;
  arsenals: number;
  efficiencyMilli: number;
  /** Work done towards the next item, in thousandths. */
  progressMilli: number;
}

export interface ConstructionProject {
  state: StateId;
  building: Building;
  progressMilli: number;
}

/** Workshops a country owns across all its states. */
export function totalWorkshops(state: GameState, country: CountryId): number {
  return workshopTotals(state)[country] ?? 0;
}

/**
 * Workshops of every country, counted in one pass over the states.
 * A sum of whole numbers is the same in any order, so this loop needs no sorting.
 */
export function workshopTotals(state: GameState): Record<CountryId, number> {
  const totals: Record<CountryId, number> = {};
  for (const id in state.states) {
    const s = state.states[id]!;
    totals[s.owner] = (totals[s.owner] ?? 0) + s.workshops;
  }
  return totals;
}

export interface LedgerProject {
  state: StateId;
  building: Building;
  progressMilli: number;
  costMilli: number;
  workshops: number;
  /** Work added per day at the current assignment, in thousandths. */
  dailyMilli: number;
  /** Whole days until done at the current rate, or -1 when no Workshop is assigned. */
  daysLeft: number;
}

/** Where a country's Workshops go, with every cause listed so the interface can explain it. */
export interface EconomyLedger {
  workshops: number;
  civilianNeeds: number;
  available: number;
  assigned: number;
  idle: number;
  projects: LedgerProject[];
}

/** Works out how a country's Workshops are split today. Pure: changes nothing. */
export function economyLedger(state: GameState, rules: EconomyRules, countryId: CountryId, totals?: Record<CountryId, number>): EconomyLedger {
  const country = state.countries[countryId];
  const workshops = (totals ?? workshopTotals(state))[countryId] ?? 0;
  // Round civilian needs up so a tiny economy cannot build with its only Workshop for free.
  const civilianNeeds = Math.min(workshops, Math.ceil((workshops * rules.civilianNeedsMilli) / MILLI));
  const available = workshops - civilianNeeds;
  let left = available;
  const projects: LedgerProject[] = [];
  for (const project of country?.construction ?? []) {
    const assigned = Math.min(left, rules.maxWorkshopsPerProject);
    left -= assigned;
    const level = state.states[project.state]?.infrastructure ?? 0;
    const speedMilli = MILLI + level * rules.infrastructureSpeedBonusMilli;
    const dailyMilli = Math.floor((assigned * rules.workshopOutputDailyMilli * speedMilli) / MILLI);
    const costMilli = rules.buildings[project.building].costMilli;
    const remaining = costMilli - project.progressMilli;
    projects.push({
      state: project.state,
      building: project.building,
      progressMilli: project.progressMilli,
      costMilli,
      workshops: assigned,
      dailyMilli,
      daysLeft: dailyMilli > 0 ? Math.ceil(remaining / dailyMilli) : -1,
    });
  }
  return { workshops, civilianNeeds, available, assigned: available - left, idle: left, projects };
}

/** How many of a building are already queued for a state by its owner. */
export function queuedCount(state: GameState, stateId: StateId, building: Building): number {
  const owner = state.states[stateId]?.owner;
  const queue = owner ? state.countries[owner]?.construction ?? [] : [];
  let count = 0;
  for (const project of queue) if (project.state === stateId && project.building === building) count++;
  return count;
}

/** Free building slots in a state, counting what is already queued. */
export function freeSlots(state: GameState, stateId: StateId): number {
  const s = state.states[stateId];
  if (!s) return 0;
  return s.slots - s.workshops - s.arsenals - queuedCount(state, stateId, 'workshop') - queuedCount(state, stateId, 'arsenal');
}

/** Runs one day of construction for every country. */
export function dailyConstruction(state: GameState, rules: EconomyRules): void {
  // Counted once for the day. A Workshop finished today starts work tomorrow.
  let totals: Record<CountryId, number> | undefined;
  for (const countryId of sortedIds(state.countries)) {
    const country = state.countries[countryId]!;
    if (country.construction.length === 0) continue;
    totals ??= workshopTotals(state);
    const ledger = economyLedger(state, rules, countryId, totals);
    const unfinished: ConstructionProject[] = [];
    country.construction.forEach((project, i) => {
      const target = state.states[project.state];
      // A state lost to another country takes its building sites with it.
      if (!target || target.owner !== countryId) return;
      project.progressMilli += ledger.projects[i]!.dailyMilli;
      if (project.progressMilli < rules.buildings[project.building].costMilli) {
        unfinished.push(project);
      } else if (project.building === 'workshop') {
        target.workshops += 1;
      } else if (project.building === 'arsenal') {
        target.arsenals += 1;
      } else {
        target.infrastructure += 1;
      }
    });
    country.construction = unfinished;
  }
}

/** Arsenals of every country, counted in one pass. Order does not matter for a sum. */
export function arsenalTotals(state: GameState): Record<CountryId, number> {
  const totals: Record<CountryId, number> = {};
  for (const id in state.states) {
    const s = state.states[id]!;
    totals[s.owner] = (totals[s.owner] ?? 0) + s.arsenals;
  }
  return totals;
}

export interface LedgerLine {
  equipment: EquipmentId;
  arsenals: number;
  efficiencyMilli: number;
  /** Work done per day, in thousandths. */
  dailyMilli: number;
  /** Items finished per day, in thousandths of an item. */
  itemsDailyMilli: number;
  costMilli: number;
  stock: number;
}

/** Where a country's Arsenals go and what they turn out, with the figures behind each number. */
export interface ProductionLedger {
  arsenals: number;
  assigned: number;
  idle: number;
  lines: LedgerLine[];
}

function lineDailyMilli(rules: EconomyRules, line: ProductionLine): number {
  return Math.floor((line.arsenals * rules.arsenalOutputDailyMilli * line.efficiencyMilli) / MILLI);
}

/** Works out a country's production today. Pure: changes nothing. */
export function productionLedger(state: GameState, rules: EconomyRules, countryId: CountryId, totals?: Record<CountryId, number>): ProductionLedger {
  const country = state.countries[countryId];
  const arsenals = (totals ?? arsenalTotals(state))[countryId] ?? 0;
  let assigned = 0;
  const lines: LedgerLine[] = [];
  for (const line of country?.production ?? []) {
    assigned += line.arsenals;
    const costMilli = rules.equipment[line.equipment]?.costMilli ?? 0;
    const dailyMilli = lineDailyMilli(rules, line);
    lines.push({
      equipment: line.equipment,
      arsenals: line.arsenals,
      efficiencyMilli: line.efficiencyMilli,
      dailyMilli,
      itemsDailyMilli: costMilli > 0 ? Math.floor((dailyMilli * MILLI) / costMilli) : 0,
      costMilli,
      stock: country?.stockpile[line.equipment] ?? 0,
    });
  }
  return { arsenals, assigned, idle: arsenals - assigned, lines };
}

/** Efficiency of a line after Arsenals are added: the newcomers start at the bottom and pull the average down. */
export function blendedEfficiency(rules: EconomyRules, line: ProductionLine, arsenals: number): number {
  if (arsenals <= line.arsenals || arsenals === 0) return line.efficiencyMilli;
  const added = arsenals - line.arsenals;
  return Math.floor((line.efficiencyMilli * line.arsenals + rules.lineEfficiencyStartMilli * added) / arsenals);
}

/** Runs one day of production for every country. */
export function dailyProduction(state: GameState, rules: EconomyRules): void {
  let totals: Record<CountryId, number> | undefined;
  for (const countryId of sortedIds(state.countries)) {
    const country = state.countries[countryId]!;
    if (country.production.length === 0) continue;
    totals ??= arsenalTotals(state);
    // Arsenals lost with their states come off the last lines first.
    let over = country.production.reduce((sum, line) => sum + line.arsenals, 0) - (totals[countryId] ?? 0);
    for (let i = country.production.length - 1; i >= 0 && over > 0; i--) {
      const cut = Math.min(over, country.production[i]!.arsenals);
      country.production[i]!.arsenals -= cut;
      over -= cut;
    }
    for (const line of country.production) {
      if (line.arsenals === 0) continue;
      const cost = rules.equipment[line.equipment]?.costMilli ?? 0;
      if (cost <= 0) continue;
      line.progressMilli += lineDailyMilli(rules, line);
      const made = Math.floor(line.progressMilli / cost);
      if (made > 0) {
        line.progressMilli -= made * cost;
        country.stockpile[line.equipment] = (country.stockpile[line.equipment] ?? 0) + made;
      }
      const gap = rules.lineEfficiencyCapMilli - line.efficiencyMilli;
      if (gap > 0) line.efficiencyMilli += Math.max(1, Math.floor((gap * rules.lineEfficiencyGainMilli) / MILLI));
    }
  }
}
