import { MILLI, sortedIds, type CountryId, type GameState, type StateId } from './state';

/** Things that can be built in a state. Arsenals and Shipyards arrive with production lines. */
export const BUILDINGS = ['workshop', 'infrastructure'] as const;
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
  return s.slots - s.workshops - queuedCount(state, stateId, 'workshop');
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
      } else {
        target.infrastructure += 1;
      }
    });
    country.construction = unfinished;
  }
}
