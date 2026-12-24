import { tally } from './ledger';
import { note, noting } from './diary';
import type { StrategyBook } from './strategy';
import type { AnchorBook } from './anchors';
import type { DifficultyRules } from './wartime';
import { techBonus, withBonus, type ResearchRules } from './research';
import { atWarAtAll, civilianNeedsFor, conscriptionOutputMilli, constructionBonusFor, conversionCostFor, stabilityEffect, type PoliticsRules } from './politics';
import { modifierOf, type AgendaBook } from './agenda';
import { MILLI, enemyHeld, sortedIds, type CountryId, type GameState, type RegionState, type StateId } from './state';
import { tradeWorkshops, yardSlots, type TradeRules } from './trade';
import type { PopulationRules } from './population';
import { canProduce, licenceCostMilli } from './traderelations';

/** Workshops or Arsenals of a state still at work after bombing, to the nearest whole one. */
export function afterBombing(count: number, bombedMilli: number | undefined): number {
  return bombedMilli ? Math.floor((count * (MILLI - bombedMilli) + MILLI / 2) / MILLI) : count;
}

/** Things that can be built in a state. Shipyards arrive with the navy. */
export const BUILDINGS = ['workshop', 'arsenal', 'infrastructure', 'fort', 'antiAir', 'shipyard', 'coastalFort', 'radar', 'refinery', 'airfield', 'navalBase'] as const;
export type Building = (typeof BUILDINGS)[number];

/** The level of a building that has levels (infrastructure, forts, anti-aircraft guns) in a state. */
export function buildingLevel(region: RegionState, building: Building): number {
  if (building === 'infrastructure') return region.infrastructure;
  if (building === 'fort') return region.forts ?? 0;
  if (building === 'antiAir') return region.antiAir ?? 0;
  if (building === 'shipyard') return region.shipyards ?? 0;
  if (building === 'coastalFort') return region.coastalForts ?? 0;
  if (building === 'radar') return region.radar ?? 0;
  if (building === 'refinery') return region.refineries ?? 0;
  // Airfields and naval bases are kept outside the state record: see siteLevel.
  if (building === 'airfield' || building === 'navalBase') return 0;
  return building === 'workshop' ? region.workshops : region.arsenals;
}

/**
 * The level of a building at a site: airfields are kept by state (`GameState.airfields`), naval bases
 * by coastal province (`GameState.navalBases`), everything else on the state itself.
 */
export function siteLevel(state: GameState, stateId: StateId, building: Building, province?: number): number {
  if (building === 'airfield') return state.airfields[stateId] ?? 0;
  if (building === 'navalBase') return province !== undefined ? state.navalBases[province] ?? 0 : 0;
  const region = state.states[stateId];
  return region ? buildingLevel(region, building) : 0;
}

/** How many of a building are queued by a state's owner at one site (for naval bases, one province). */
export function queuedAt(state: GameState, stateId: StateId, building: Building, province?: number): number {
  const owner = state.states[stateId]?.owner;
  let count = 0;
  for (const project of (owner ? state.countries[owner]?.construction : undefined) ?? []) {
    if (project.state === stateId && project.building === building && project.province === province) count++;
  }
  return count;
}

/** Balance numbers, loaded from data/rules/economy.json. */
export interface EconomyRules {
  /**
   * Which plants burn the coal and steel of `resources.needPerFactoryDailyTonnes`: 'all' Workshops
   * and Arsenals, or 'military' Arsenals and Shipyards, the plants a shortage slows. Absent: 'all'.
   */
  resourceUsers?: 'all' | 'military';
  /** Share of Workshops kept busy serving the population, in thousandths. */
  civilianNeedsMilli: number;
  /** Construction work one Workshop does per day, in thousandths. */
  workshopOutputDailyMilli: number;
  maxWorkshopsPerProject: number;
  maxQueueLength: number;
  /**
   * Countries whose building runs slower until they are at war: change to construction speed in
   * thousandths (negative). The United States of the 1930s had the means and no will to arm.
   */
  peaceSlowdown?: Record<CountryId, { constructionMilli: number; /** Why, for the tooltip: a text key ending (absent = no will to arm). */ reason?: string }>;
  /** Extra construction speed per infrastructure level in the state, in thousandths. */
  infrastructureSpeedBonusMilli: number;
  /**
   * `yieldsYearly`: raw materials each level makes, in thousand tonnes a year (refineries make oil).
   * `onUnsettled`: may be built on land won at a peace before it has settled (army engineers build it).
   */
  buildings: Record<Building, { costMilli: number; usesSlot: boolean; maxLevel: number; onUnsettled?: boolean; yieldsYearly?: Record<ResourceId, number> }>;
  /**
   * Factories that can be changed over in place, by what they become: what they were, and the work it takes
   * before the economy law's share (`conversionCostMilli` in politics.json). Absent: none can.
   */
  conversions?: Partial<Record<Building, { from: Building; costMilli: number }>>;
  /** Production work one Arsenal does per day at full efficiency, in thousandths. */
  arsenalOutputDailyMilli: number;
  maxProductionLines: number;
  /** A new line, or Arsenals new to a line, start at this efficiency (thousandths). */
  lineEfficiencyStartMilli: number;
  lineEfficiencyCapMilli: number;
  /** Each day a line closes this share (thousandths) of its gap to the cap. */
  lineEfficiencyGainMilli: number;
  /**
   * Switching a line to other equipment: it keeps `keepMilli` of its efficiency, or `familyKeepMilli` when
   * both are in one family (light to medium tanks, fighters to bombers), never less than a new line's start.
   * Absent: a line cannot be switched, only removed and added again.
   */
  lineSwitch?: { keepMilli: number; familyKeepMilli: number; families: Record<string, EquipmentId[]> };
  /**
   * What can be produced, the work one item takes in thousandths, and the technology needed first, if any.
   * `materialsMilli`: raw materials each Arsenal on a line of it uses a day, in thousandths of a tonne
   * (kilograms). A line short of one works at the share of it in store (see `dailyProduction`).
   */
  equipment: Record<EquipmentId, EquipmentRule>;
  /**
   * Raw materials, and what each Workshop or Arsenal uses of them per day, in tonnes.
   * `tonnesPerUnit`: tonnes in one unit of a state's yearly output (default 1000: thousand tonnes a year;
   * 1 for a material counted in tonnes, such as tungsten ore).
   */
  resources: Record<ResourceId, ResourceRule>;
  /** Research rules, from data/rules/research.json. Without them nobody researches. */
  research?: ResearchRules;
  /** Politics and diplomacy (data/rules/politics.json). Without it, laws have no effect and Mandate is a flat daily sum. */
  politics?: PoliticsRules;
  /** Agendas (national goal trees), from data/agendas. Not in economy.json: added when the game loads. */
  agendas?: AgendaBook;
  /** The computer's strategy files (data/ai/). Without them the computer plays its old, plain way. */
  strategy?: StrategyBook;
  /** The Timeline layer: dated historical anchors that steer the computer in Historical play (data/ai/anchors.json). Without it the computer is not steered. */
  anchors?: AnchorBook;
  /** Trade, shortages, shipyards and fuel (src/sim/trade.ts). Without them none of these apply. */
  trade?: TradeRules;
  /** Difficulty levels (data/rules/difficulty.json). Without them there is one difficulty. */
  difficulty?: DifficultyRules;
  /** People: growth, manpower and what land is worth (data/rules/population.json). Absent: nobody is born or dies. */
  population?: PopulationRules;
  /** When the computer turns from building Workshops to building Arsenals, in days after 1 January 1936. War also turns it. */
  aiArsenalsFromDay?: number;
}

export type ResourceId = string;

export interface ResourceRule {
  needPerFactoryDailyTonnes: number;
  tonnesPerUnit?: number;
}

export interface EquipmentRule {
  costMilli: number;
  requires?: string;
  materialsMilli?: Record<ResourceId, number>;
}

/** Tonnes in one unit of a state's yearly output of a raw material. */
export function tonnesPerUnit(rules: EconomyRules, resource: ResourceId): number {
  return rules.resources[resource]?.tonnesPerUnit ?? 1000;
}

export type EquipmentId = string;

/** Arsenals making one kind of equipment. They get better at it the longer they keep at it. */
export interface ProductionLine {
  equipment: EquipmentId;
  arsenals: number;
  efficiencyMilli: number;
  /** Work done towards the next item, in thousandths. */
  progressMilli: number;
  /** Share of the line's raw materials in store today, in thousandths (EquipmentRule.materialsMilli). Absent: all of them. */
  materialMilli?: number;
}

export interface ConstructionProject {
  state: StateId;
  building: Building;
  progressMilli: number;
  /** For a naval base: the coastal province it is built in. */
  province?: number;
  /** A factory of the state's own changed over in place (EconomyRules.conversions). Absent: a new building. */
  convert?: true;
}

/** The work it takes a country to change a factory into `to`, in thousandths, with its economy law. 0 when it cannot be done. */
export function conversionCostMilli(state: GameState, rules: EconomyRules, country: CountryId, to: Building): number {
  const rule = rules.conversions?.[to];
  if (!rule) return 0;
  return Math.floor((rule.costMilli * (MILLI + (rules.politics ? conversionCostFor(state, rules.politics, country) : 0))) / MILLI);
}

/** The work a building site takes in all, in thousandths. */
export function projectCostMilli(state: GameState, rules: EconomyRules, country: CountryId, project: Pick<ConstructionProject, 'building' | 'convert'>): number {
  return project.convert ? conversionCostMilli(state, rules, country, project.building) : rules.buildings[project.building].costMilli;
}

/** How many factories of a state can still be changed into `to`, less those already queued for it. */
export function convertible(state: GameState, rules: EconomyRules, stateId: StateId, to: Building): number {
  const region = state.states[stateId], rule = rules.conversions?.[to];
  if (!region || !rule) return 0;
  const queue = state.countries[region.owner]?.construction ?? [];
  return Math.max(0, buildingLevel(region, rule.from) - queue.filter((p) => p.convert && p.state === stateId && p.building === to).length);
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
    const occ = state.occupation[id];
    const user = occ ? occ.occupier : s.owner;
    const working = afterBombing(s.workshops, s.bombedMilli);
    totals[user] = (totals[user] ?? 0) + (occ ? Math.floor((working * occ.yieldMilli) / MILLI) : working);
  }
  return totals;
}

export interface LedgerProject {
  state: StateId;
  building: Building;
  /** A factory changed over in place, not a new building. */
  convert?: true;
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
  /** Share of Workshops serving the population, in thousandths, after Conditions. */
  needsMilli: number;
  /** Construction speed from Conditions, in thousandths. */
  conditionSpeedMilli: number;
  /** Construction speed lost to a peacetime slowdown (see EconomyRules.peaceSlowdown), in thousandths; 0 or less. */
  peaceSlowMilli: number;
  /** Why the country builds slowly at peace (EconomyRules.peaceSlowdown reason), when it does. */
  peaceSlowReason?: string;
  workshops: number;
  civilianNeeds: number;
  /** Workshops earned by selling raw materials (positive) or paid out for buying them (negative). */
  traded: number;
  available: number;
  assigned: number;
  idle: number;
  projects: LedgerProject[];
}

/**
 * Everything that speeds or slows a country's building beside the state's infrastructure, in
 * thousandths, cause by cause: research, the trade law and advisors, Conditions and difficulty,
 * and the peacetime slowdown.
 */
export function constructionSpeed(state: GameState, rules: EconomyRules, countryId: CountryId) {
  const researchMilli = techBonus(state, countryId, 'industry.construction');
  const politics = rules.politics ? constructionBonusFor(state, rules.politics, countryId) : { totalMilli: 0, parts: [] };
  const conditionMilli = modifierOf(state, countryId, 'constructionSpeedMilli');
  // Some countries build slowly until they go to war.
  const slow = !atWarAtAll(state, countryId) ? rules.peaceSlowdown?.[countryId] : undefined;
  const peaceSlowMilli = slow?.constructionMilli ?? 0;
  return {
    totalMilli: researchMilli + politics.totalMilli + conditionMilli + peaceSlowMilli,
    researchMilli,
    politics: politics.parts,
    conditionMilli,
    peaceSlowMilli,
    ...(peaceSlowMilli < 0 && slow?.reason ? { peaceSlowReason: slow.reason } : {}),
  };
}

/** Works out how a country's Workshops are split today. Pure: changes nothing. */
export function economyLedger(state: GameState, rules: EconomyRules, countryId: CountryId, totals?: Record<CountryId, number>, trade?: Record<CountryId, number>): EconomyLedger {
  const country = state.countries[countryId];
  const workshops = (totals ?? workshopTotals(state))[countryId] ?? 0;
  // Round civilian needs up so a tiny economy cannot build with its only Workshop for free.
  // The economy law sets the share kept for civilian needs.
  const needsMilli = Math.max(0, ((rules.politics && civilianNeedsFor(state, rules.politics, countryId)) ?? rules.civilianNeedsMilli) + modifierOf(state, countryId, 'civilianNeedsMilli'));
  const civilianNeeds = Math.min(workshops, Math.ceil((workshops * needsMilli) / MILLI));
  const speed = constructionSpeed(state, rules, countryId);
  const { conditionMilli: conditionSpeedMilli, peaceSlowMilli } = speed;
  // Workshops paid out for raw materials bought, or earned by selling them.
  const traded = (trade ?? (rules.trade ? tradeWorkshops(state, rules) : {}))[countryId] ?? 0;
  const available = Math.max(0, workshops - civilianNeeds + traded);
  let left = available;
  const projects: LedgerProject[] = [];
  for (const project of country?.construction ?? []) {
    const assigned = Math.min(left, rules.maxWorkshopsPerProject);
    left -= assigned;
    const level = state.states[project.state]?.infrastructure ?? 0;
    const speedMilli = Math.max(0, MILLI + level * rules.infrastructureSpeedBonusMilli + speed.totalMilli);
    const dailyMilli = Math.floor((assigned * rules.workshopOutputDailyMilli * speedMilli) / MILLI);
    const costMilli = projectCostMilli(state, rules, countryId, project);
    const remaining = costMilli - project.progressMilli;
    projects.push({
      state: project.state,
      building: project.building,
      ...(project.convert ? { convert: true as const } : {}),
      progressMilli: project.progressMilli,
      costMilli,
      workshops: assigned,
      dailyMilli,
      daysLeft: dailyMilli > 0 ? Math.ceil(remaining / dailyMilli) : -1,
    });
  }
  return { needsMilli, conditionSpeedMilli, peaceSlowMilli, ...(speed.peaceSlowReason ? { peaceSlowReason: speed.peaceSlowReason } : {}), workshops, civilianNeeds, traded, available, assigned: available - left, idle: left, projects };
}

/** How many new ones of a building are already queued for a state by its owner (a factory changed over in place is not new). */
export function queuedCount(state: GameState, stateId: StateId, building: Building): number {
  const owner = state.states[stateId]?.owner;
  const queue = owner ? state.countries[owner]?.construction ?? [] : [];
  let count = 0;
  for (const project of queue) if (project.state === stateId && project.building === building && !project.convert) count++;
  return count;
}

/**
 * Building slots in a state: its own, plus its owner's industry research (`industry.slots`,
 * thousandths of the state's own, at most as many again).
 */
export function stateSlots(state: GameState, stateId: StateId): number {
  const s = state.states[stateId];
  if (!s) return 0;
  const bonus = Math.min(MILLI, Math.max(0, techBonus(state, s.owner, 'industry.slots')));
  return s.slots + Math.floor((s.slots * bonus) / MILLI);
}

/** Free building slots in a state, counting what is already queued. */
export function freeSlots(state: GameState, stateId: StateId): number {
  const s = state.states[stateId];
  if (!s) return 0;
  return stateSlots(state, stateId) - s.workshops - s.arsenals - (s.shipyards ?? 0) - queuedCount(state, stateId, 'workshop') - queuedCount(state, stateId, 'arsenal') - queuedCount(state, stateId, 'shipyard');
}

/** Runs one day of construction for every country. */
export function dailyConstruction(state: GameState, rules: EconomyRules, ids: string[] = sortedIds(state.countries)): void {
  // Counted once for the day. A Workshop finished today starts work tomorrow.
  let totals: Record<CountryId, number> | undefined;
  let trade: Record<CountryId, number> | undefined;
  for (const countryId of ids) {
    const country = state.countries[countryId]!;
    if (country.construction.length === 0) continue;
    totals ??= workshopTotals(state);
    trade ??= rules.trade ? tradeWorkshops(state, rules) : {};
    const ledger = economyLedger(state, rules, countryId, totals, trade);
    const unfinished: ConstructionProject[] = [];
    country.construction.forEach((project, i) => {
      const target = state.states[project.state];
      // A state lost to another country takes its building sites with it.
      if (!target || target.owner !== countryId) return;
      // Work stops on ground the enemy holds in full, and starts again when it is back.
      if (enemyHeld(state, project.state)) { unfinished.push(project); return; }
      project.progressMilli += ledger.projects[i]!.dailyMilli;
      if (project.progressMilli < ledger.projects[i]!.costMilli) {
        unfinished.push(project);
      } else if (project.convert) {
        // One factory becomes the other. Gone in the meantime: nothing to change.
        const from = rules.conversions?.[project.building]?.from;
        if (from === 'workshop' && target.workshops > 0) { target.workshops -= 1; target.arsenals += 1; }
        else if (from === 'arsenal' && target.arsenals > 0) { target.arsenals -= 1; target.workshops += 1; }
      } else if (rules.buildings[project.building].maxLevel > 0 && siteLevel(state, project.state, project.building, project.province) >= rules.buildings[project.building].maxLevel) {
        // Already raised to the top while this site was being worked on (by an Agenda goal): nothing more to add.
      } else if (project.building === 'workshop') {
        target.workshops += 1;
      } else if (project.building === 'arsenal') {
        target.arsenals += 1;
      } else if (project.building === 'fort') {
        target.forts = (target.forts ?? 0) + 1;
      } else if (project.building === 'shipyard') {
        target.shipyards = (target.shipyards ?? 0) + 1;
      } else if (project.building === 'antiAir') {
        target.antiAir = (target.antiAir ?? 0) + 1;
      } else if (project.building === 'coastalFort') {
        target.coastalForts = (target.coastalForts ?? 0) + 1;
      } else if (project.building === 'radar') {
        target.radar = (target.radar ?? 0) + 1;
      } else if (project.building === 'refinery') {
        target.refineries = (target.refineries ?? 0) + 1;
      } else if (project.building === 'airfield') {
        state.airfields[project.state] = (state.airfields[project.state] ?? 0) + 1;
      } else if (project.building === 'navalBase') {
        if (project.province !== undefined) addNavalBaseLevel(state, project.province);
      } else {
        target.infrastructure += 1;
      }
    });
    country.construction = unfinished;
  }
}

/**
 * Where a state's next naval base level goes: its biggest naval base (lowest province on a tie), else its
 * first commercial port, else its first coastal province. -1 for a state with no coast.
 */
export function navalBaseSite(state: GameState, map: { provincesOfState: Record<string, number[]>; seaOf: number[] }, stateId: StateId): number {
  const provinces = map.provincesOfState[stateId] ?? [];
  let best = -1;
  for (const p of provinces) if (state.navalBases[p] !== undefined && (best < 0 || state.navalBases[p]! > state.navalBases[best]!)) best = p;
  if (best >= 0) return best;
  for (const p of provinces) if ((map.seaOf[p] ?? 0) > 0 && state.ports.includes(p)) return p;
  for (const p of provinces) if ((map.seaOf[p] ?? 0) > 0) return p;
  return -1;
}

/** Raises a naval base by one level, making the province a port if it was not one. */
export function addNavalBaseLevel(state: GameState, province: number): void {
  state.navalBases[province] = (state.navalBases[province] ?? 0) + 1;
  if (!state.ports.includes(province)) {
    state.ports.push(province);
    state.ports.sort((a, b) => a - b);
  }
}

/** Arsenals of every country, counted in one pass. Order does not matter for a sum. */
export function arsenalTotals(state: GameState): Record<CountryId, number> {
  const totals: Record<CountryId, number> = {};
  for (const id in state.states) {
    const s = state.states[id]!;
    const occ = state.occupation[id];
    const user = occ ? occ.occupier : s.owner;
    const working = afterBombing(s.arsenals, s.bombedMilli);
    totals[user] = (totals[user] ?? 0) + (occ ? Math.floor((working * occ.yieldMilli) / MILLI) : working);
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
  /** Share of its raw materials the line had today, in thousandths (absent: all). */
  materialMilli?: number;
}

/** Where a country's Arsenals go and what they turn out, with the figures behind each number. */
export interface ProductionLedger {
  /** Change to output from Conditions, the conscription law and stability, in thousandths. */
  bonusMilli: number;
  /** The part of `bonusMilli` that comes from stability. */
  stabilityMilli: number;
  arsenals: number;
  assigned: number;
  idle: number;
  lines: LedgerLine[];
}

/** Change to Arsenal output from Conditions, the conscription law and stability, in thousandths. */
export function productionBonusMilli(state: GameState, rules: EconomyRules, country: CountryId): number {
  return modifierOf(state, country, 'productionOutputMilli') + (rules.politics ? conscriptionOutputMilli(state, rules.politics, country) + stabilityEffect(state, rules.politics, country, 'outputMilli') : 0);
}

function lineDailyMilli(state: GameState, rules: EconomyRules, country: CountryId, line: ProductionLine, bonusMilli = productionBonusMilli(state, rules, country)): number {
  const output = withBonus(rules.arsenalOutputDailyMilli, techBonus(state, country, 'industry.arsenalOutput'));
  const daily = Math.floor((line.arsenals * output * line.efficiencyMilli) / MILLI);
  // Extra output from Agenda Conditions and high stability, less what a heavy conscription law or unrest takes.
  return Math.max(0, Math.floor((daily * (MILLI + bonusMilli)) / MILLI));
}

/** Work one item takes a country, in thousandths. Newer generations from research cost more. */
export function equipmentCostMilli(state: GameState, rules: EconomyRules, country: CountryId, equipment: EquipmentId): number {
  const base = rules.equipment[equipment]?.costMilli ?? 0;
  // Made under licence, without the research behind it, it takes more work.
  return withBonus(base, techBonus(state, country, `cost.${equipment}`) + licenceCostMilli(state, rules, country, equipment));
}

/** The highest efficiency a country's lines can reach, with research. */
export function lineEfficiencyCap(state: GameState, rules: EconomyRules, country: CountryId): number {
  return Math.min(MILLI, rules.lineEfficiencyCapMilli + techBonus(state, country, 'industry.lineCap'));
}

/** Works out a country's production today. Pure: changes nothing. */
export function productionLedger(state: GameState, rules: EconomyRules, countryId: CountryId, totals?: Record<CountryId, number>): ProductionLedger {
  const country = state.countries[countryId];
  const arsenals = (totals ?? arsenalTotals(state))[countryId] ?? 0;
  const bonusMilli = productionBonusMilli(state, rules, countryId);
  let assigned = 0;
  const lines: LedgerLine[] = [];
  for (const line of country?.production ?? []) {
    assigned += line.arsenals;
    const costMilli = equipmentCostMilli(state, rules, countryId, line.equipment);
    const dailyMilli = lineDailyMilli(state, rules, countryId, line, bonusMilli);
    lines.push({
      equipment: line.equipment,
      arsenals: line.arsenals,
      efficiencyMilli: line.efficiencyMilli,
      dailyMilli,
      itemsDailyMilli: costMilli > 0 ? Math.floor((dailyMilli * MILLI) / costMilli) : 0,
      costMilli,
      stock: country?.stockpile[line.equipment] ?? 0,
      ...(line.materialMilli !== undefined ? { materialMilli: line.materialMilli } : {}),
    });
  }
  return { arsenals, assigned, idle: arsenals - assigned, lines, bonusMilli, stabilityMilli: stabilityEffect(state, rules.politics, countryId, 'outputMilli') };
}

/** Efficiency of a line after Arsenals are added: the newcomers start at the bottom and pull the average down. */
export function blendedEfficiency(rules: EconomyRules, line: ProductionLine, arsenals: number): number {
  if (arsenals <= line.arsenals || arsenals === 0) return line.efficiencyMilli;
  const added = arsenals - line.arsenals;
  return Math.floor((line.efficiencyMilli * line.arsenals + rules.lineEfficiencyStartMilli * added) / arsenals);
}

/** The family an equipment belongs to for switching lines, or '' for none. */
export function equipmentFamily(rules: EconomyRules, equipment: EquipmentId): string {
  const families = rules.lineSwitch?.families;
  if (!families) return '';
  for (const family of Object.keys(families).sort()) if (families[family]!.includes(equipment)) return family;
  return '';
}

/** Efficiency a line keeps when its Arsenals switch from one equipment to another, and what share that is. */
export function switchedEfficiency(rules: EconomyRules, line: ProductionLine, to: EquipmentId): { efficiencyMilli: number; keepMilli: number; sameFamily: boolean } {
  const sw = rules.lineSwitch;
  const family = equipmentFamily(rules, line.equipment);
  const sameFamily = family !== '' && family === equipmentFamily(rules, to);
  const keepMilli = !sw ? 0 : sameFamily ? sw.familyKeepMilli : sw.keepMilli;
  return { efficiencyMilli: Math.max(rules.lineEfficiencyStartMilli, Math.floor((line.efficiencyMilli * keepMilli) / MILLI)), keepMilli, sameFamily };
}

/**
 * Arsenals lost with their states come off the last lines first. Run before production and again
 * at the end of the day, after peace deals, civil wars and events have moved land.
 */
export function trimProductionLines(state: GameState, ids: string[] = sortedIds(state.countries)): void {
  let totals: Record<CountryId, number> | undefined;
  for (const countryId of ids) {
    const country = state.countries[countryId]!;
    if (country.production.length === 0) continue;
    totals ??= arsenalTotals(state);
    let over = country.production.reduce((sum, line) => sum + line.arsenals, 0) - (totals[countryId] ?? 0);
    for (let i = country.production.length - 1; i >= 0 && over > 0; i--) {
      const cut = Math.min(over, country.production[i]!.arsenals);
      country.production[i]!.arsenals -= cut;
      over -= cut;
    }
  }
}

/** Runs one day of production for every country. */
export function dailyProduction(state: GameState, rules: EconomyRules, ids: string[] = sortedIds(state.countries)): void {
  trimProductionLines(state, ids);
  for (const countryId of ids) {
    const country = state.countries[countryId]!;
    if (country.production.length === 0) continue;
    const cap = lineEfficiencyCap(state, rules, countryId);
    let bonusMilli: number | undefined;
    const gainMilli = withBonus(rules.lineEfficiencyGainMilli, techBonus(state, countryId, 'industry.lineGain'));
    // The materials each line needs today come out of store first; a line short of one works at the share it got.
    if (rules.trade) lineMaterials(state, rules, countryId);
    for (const line of country.production) {
      if (line.arsenals === 0) continue;
      // A line whose licence has ended stands idle until it is switched or the research is done.
      if (rules.equipment[line.equipment]?.requires && !canProduce(state, rules, countryId, line.equipment)) continue;
      const cost = equipmentCostMilli(state, rules, countryId, line.equipment);
      if (cost <= 0) continue;
      // Short of raw materials, the Arsenals turn out less: short of coal and steel the whole
      // industry (industryMilli), short of a line's own materials that line.
      const lineShare = line.materialMilli ?? MILLI;
      line.progressMilli += Math.floor((Math.floor((lineDailyMilli(state, rules, countryId, line, (bonusMilli ??= productionBonusMilli(state, rules, countryId))) * (country.industryMilli ?? MILLI)) / MILLI) * lineShare) / MILLI);
      const made = Math.floor(line.progressMilli / cost);
      if (made > 0) {
        line.progressMilli -= made * cost;
        country.stockpile[line.equipment] = (country.stockpile[line.equipment] ?? 0) + made;
        tally(`made.${line.equipment}`, countryId, made);
      }
      const gap = cap - line.efficiencyMilli;
      if (gap > 0) line.efficiencyMilli += Math.max(1, Math.floor((gap * gainMilli) / MILLI));
    }
  }
}

/** Thousandths of a tonne of each raw material a line uses a day at full supply. */
function lineNeedMilli(rules: EconomyRules, line: ProductionLine, resource: ResourceId): number {
  return line.arsenals * (rules.equipment[line.equipment]?.materialsMilli?.[resource] ?? 0);
}

/**
 * Tonnes a day of each raw material a country's production lines use, and its shipyards while
 * they build warships (TradeRules.ships materialsMilli). Pure.
 */
export function materialNeeds(state: GameState, rules: EconomyRules, countryId: CountryId, yards?: number): Record<ResourceId, number> {
  const country = state.countries[countryId];
  const milli: Record<ResourceId, number> = {};
  if (!country) return milli;
  for (const line of country.production) {
    const per = rules.equipment[line.equipment]?.materialsMilli;
    if (!per || line.arsenals === 0) continue;
    for (const r in per) milli[r] = (milli[r] ?? 0) + line.arsenals * per[r]!;
  }
  // Ships on the slips: each yard on a ship uses that ship's materials (TradeRules.ships[kind].materialsMilli).
  const trade = rules.trade;
  if (trade && country.shipQueue?.length) {
    const building = country.shipQueue.filter((s) => s.progressMilli < (trade.ships[s.kind]?.costMilli ?? 0));
    if (building.some((s) => trade.ships[s.kind]?.materialsMilli)) {
      const slots = yardSlots(trade, yards ?? yardsOf(state, countryId), building.length);
      slots.forEach((n, i) => {
        const per = trade.ships[building[i]!.kind]?.materialsMilli;
        if (per) for (const r in per) milli[r] = (milli[r] ?? 0) + n * per[r]!;
      });
    }
  }
  const out: Record<ResourceId, number> = {};
  for (const r of Object.keys(milli).sort()) if (milli[r]! > 0) out[r] = Math.ceil(milli[r]! / 1000);
  return out;
}

/** Shipyards of a country still at work after bombing. */
function yardsOf(state: GameState, countryId: CountryId): number {
  let n = 0;
  for (const id in state.states) { const s = state.states[id]!; if (s.owner === countryId && s.shipyards) n += afterBombing(s.shipyards, s.bombedMilli); }
  return n;
}

/**
 * Once a day, for one country: what each production line gets of the raw materials it needs.
 * Each material is shared out evenly: with half the day's need in store, every line using it
 * gets half. A line works at the share of its scarcest material, never under the trade rules'
 * shortageFloorMilli (stocks, scrap and substitutes keep some work going), and uses only what
 * that share needs. The share is kept on the line for the interface.
 */
export function lineMaterials(state: GameState, rules: EconomyRules, countryId: CountryId): void {
  const country = state.countries[countryId]!;
  const floor = rules.trade?.shortageFloorMilli ?? 0;
  const need: Record<ResourceId, number> = {};
  for (const line of country.production) {
    const per = rules.equipment[line.equipment]?.materialsMilli;
    if (per) for (const r in per) need[r] = (need[r] ?? 0) + line.arsenals * per[r]!;
  }
  const share: Record<ResourceId, number> = {};
  for (const r in need) {
    const want = need[r]!;
    const have = (country.resourceStock[r] ?? 0) * 1000;
    share[r] = want <= 0 || have >= want ? MILLI : Math.floor((have * MILLI) / want);
  }
  const used: Record<ResourceId, number> = {};
  for (const line of country.production) {
    const per = rules.equipment[line.equipment]?.materialsMilli;
    let lineShare = MILLI;
    if (per && line.arsenals > 0) {
      for (const r of Object.keys(per).sort()) if (per[r]! > 0) lineShare = Math.min(lineShare, share[r]!);
      // Below the floor the line still works at the floor, but only what is in store is used.
      const working = Math.max(floor, lineShare);
      for (const r of Object.keys(per).sort()) used[r] = (used[r] ?? 0) + Math.floor((lineNeedMilli(rules, line, r) * Math.min(working, share[r]!)) / MILLI);
      lineShare = working;
    }
    if (lineShare >= MILLI) { if (line.materialMilli !== undefined) delete line.materialMilli; }
    else {
      line.materialMilli = lineShare;
      if (noting() && per) {
        let worst = '';
        for (const r of Object.keys(per).sort()) if (per[r]! > 0 && (worst === '' || share[r]! < share[worst]!)) worst = r;
        note(state.hour, countryId, line.equipment, 'line.short', { equipment: line.equipment, arsenals: line.arsenals, shareMilli: lineShare, resource: worst, store: country.resourceStock[worst] ?? 0 });
      }
    }
  }
  for (const r of Object.keys(used).sort()) {
    const tonnes = Math.ceil(used[r]! / 1000);
    if (tonnes > 0) country.resourceStock[r] = Math.max(0, (country.resourceStock[r] ?? 0) - tonnes);
  }
}

export interface LedgerResource {
  resource: ResourceId;
  /** Tonnes a day from the states the country holds. */
  outputDaily: number;
  /** Tonnes a day its Workshops and Arsenals use: every factory's share, and what its production lines and shipyards use (`linesDaily`). */
  needDaily: number;
  /** Tonnes a day of it the production lines and shipyards use, by what they make (EquipmentRule.materialsMilli). */
  linesDaily: number;
  balanceDaily: number;
  /** Tonnes in store. */
  stock: number;
  factories: number;
}

export interface ResourceTotals {
  factories: Record<CountryId, number>;
  /** Yearly output in thousand tonnes, by country, in the order of the resource list given. */
  output: Map<CountryId, number[]>;
}

/** The plants in a state that use coal and steel (`EconomyRules.resourceUsers`). */
export function resourcePlants(s: RegionState, users: EconomyRules['resourceUsers']): number {
  return users === 'military' ? s.arsenals + (s.shipyards ?? 0) : s.workshops + s.arsenals;
}

/** One pass over every state. Order does not matter for a sum. */
export function resourceTotals(state: GameState, resources: ReadonlyArray<ResourceId>, refined?: Record<ResourceId, number>, users?: EconomyRules['resourceUsers']): ResourceTotals {
  const factories: Record<CountryId, number> = {};
  const output = new Map<CountryId, number[]>();
  const count = resources.length;
  const index = new Map(resources.map((r, i) => [r, i]));
  for (const id in state.states) {
    const s = state.states[id]!;
    // An occupied state works for the occupier, at the share its occupation yields.
    const occ = state.occupation[id];
    const user = occ ? occ.occupier : s.owner;
    const plants = resourcePlants(s, users);
    factories[user] = (factories[user] ?? 0) + (occ ? Math.floor((plants * occ.yieldMilli) / MILLI) : plants);
    const ground = s.resources;
    const refineries = refined ? s.refineries ?? 0 : 0;
    let mine: number[] | undefined;
    if (!refineries) {
      // Most states have one or two deposits: visit only those.
      for (const key in ground) {
        const r = index.get(key);
        if (r === undefined) continue;
        let amount = ground[key]!;
        if (occ) amount = Math.floor((amount * occ.yieldMilli) / MILLI);
        if (!amount) continue;
        if (!mine && !(mine = output.get(user))) output.set(user, (mine = resources.map(() => 0)));
        mine[r]! += amount;
      }
      continue;
    }
    for (let r = 0; r < count; r++) {
      // What the ground yields, and what the state's refineries make.
      let amount = ground[resources[r]!] ?? 0;
      if (refineries) amount += refineries * (refined![resources[r]!] ?? 0);
      if (occ) amount = Math.floor((amount * occ.yieldMilli) / MILLI);
      if (!amount) continue;
      if (!mine && !(mine = output.get(user))) output.set(user, (mine = resources.map(() => 0)));
      mine[r]! += amount;
    }
  }
  return { factories, output };
}

const DAYS_PER_YEAR = 365;

/** Tonnes arriving on a given day, so that 365 days add up to exactly the yearly figure. */
function dailyShare(yearlyUnits: number, day: number, unit: number): number {
  const yearly = yearlyUnits * unit;
  const d = day % DAYS_PER_YEAR;
  return Math.floor((yearly * (d + 1)) / DAYS_PER_YEAR) - Math.floor((yearly * d) / DAYS_PER_YEAR);
}

/** A country's raw materials: what comes in, what its industry uses, and what is in store. */
export function resourceLedger(state: GameState, rules: EconomyRules, countryId: CountryId, shared?: ResourceTotals): LedgerResource[] {
  const resources = Object.keys(rules.resources).sort();
  const totals = shared ?? resourceTotals(state, resources, rules.buildings.refinery?.yieldsYearly, rules.resourceUsers);
  const factories = totals.factories[countryId] ?? 0;
  const country = state.countries[countryId];
  const lines = materialNeeds(state, rules, countryId);
  return resources.map((resource, r) => {
    const yearly = withBonus(totals.output.get(countryId)?.[r] ?? 0, techBonus(state, countryId, `industry.resource.${resource}`));
    const outputDaily = Math.floor((yearly * tonnesPerUnit(rules, resource)) / DAYS_PER_YEAR);
    const linesDaily = lines[resource] ?? 0;
    const needDaily = factories * rules.resources[resource]!.needPerFactoryDailyTonnes + linesDaily;
    return { resource, outputDaily, needDaily, linesDaily, balanceDaily: outputDaily - needDaily, stock: country?.resourceStock[resource] ?? 0, factories };
  });
}

/**
 * Runs one day of extraction and use for every country. A store never drops below zero.
 * What production lines use of their own materials is taken earlier in the day, by `lineMaterials`.
 * How short industry runs is worked out by `dailyShortages` in trade.ts.
 */
export function dailyResources(state: GameState, rules: EconomyRules, day: number, ids: string[] = sortedIds(state.countries)): void {
  const resources = Object.keys(rules.resources).sort();
  const needs = resources.map((resource) => rules.resources[resource]!.needPerFactoryDailyTonnes);
  const units = resources.map((resource) => tonnesPerUnit(rules, resource));
  const totals = resourceTotals(state, resources, rules.buildings.refinery?.yieldsYearly, rules.resourceUsers);
  const bonusKeys = resources.map((resource) => `industry.resource.${resource}`);
  for (const countryId of ids) {
    const country = state.countries[countryId]!;
    const factories = totals.factories[countryId] ?? 0;
    const output = totals.output.get(countryId);
    if (factories === 0 && !output) continue;
    const stockpile = country.resourceStock;
    for (let r = 0; r < resources.length; r++) {
      const resource = resources[r]!;
      const yearly = output && output[r] ? withBonus(output[r]!, techBonus(state, countryId, bonusKeys[r]!)) : 0;
      const have = stockpile[resource] ?? 0;
      // Nothing coming in and nothing in store: nothing can change today.
      if (yearly === 0 && have === 0) continue;
      const stock = have + dailyShare(yearly, day, units[r]!) - factories * needs[r]!;
      stockpile[resource] = stock > 0 ? stock : 0;
    }
  }
}
