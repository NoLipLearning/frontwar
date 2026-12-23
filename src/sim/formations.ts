/**
 * Formations: division designs built from battalions and support companies, recruiting
 * them from manpower and stockpiled equipment, and linking formations on the map to a design.
 *
 * A design (`TemplateState`) is plain data in `GameState.templates`. Its numbers (attack,
 * width, speed and so on) are not stored: they are worked out from the battalions with the
 * rules in data/rules/land.json, so a balance change reaches every design at once.
 *
 * The standard designs (`land.rules.standardFormations`) are shared by every country and
 * cannot be edited; their IDs ('infantry', 'motorised', ...) are what the 1936 armies start
 * with. A country's own designs have IDs `T0000001` upwards, never reused.
 */

import { dateFromHour } from './calendar';
import { addUnit, controllerOf, type FormationId, type FormationRule, type LandData, type UnitState } from './land';
import { MILLI, sortedIds, type CountryId, type GameState } from './state';
import { designCost, poolMilli, spendExperience } from './experience';
import type { ProvinceId } from './world';

export type TemplateId = string;

/** One kind of battalion or support company, from data/rules/land.json. */
export interface PartRule {
  /** Row of the terrain rules it brings to the design, or '' for none. */
  unitType: string;
  men: number;
  width: number;
  /** Soft attack: its fire against men. */
  attack: number;
  /** Hard attack: its fire against armour. Absent = 0. */
  hardAttack?: number;
  defence: number;
  organisation: number;
  /** Kilometres a day on good ground. Support companies have 0: they keep up with anything. */
  speedKmPerDay: number;
  /** Its part of the design's supply use, in thousandths of a standard division. May be negative. */
  supplyMilli: number;
  trainingDays: number;
  equipment: Record<string, number>;
  /** How much of it is armoured, in thousandths. Absent = 0. */
  hardnessMilli?: number;
  /** How well it gets through armour, in thousandths. Absent = 0. */
  piercingMilli?: number;
  /** Tonnes of fuel it burns a day. Absent = 0. */
  fuelDailyTonnes?: number;
  /** Technology a country needs before it can train a design that holds this part. Absent: none. */
  requires?: string;
  /** How well it keeps an attack going under fire (tanks high), summed into the formation. Absent = 0. */
  breakthrough?: number;
  /** Share of its equipment that keeps working, in thousandths (combat.reliability). Battalions only; absent = the rules' reference. */
  reliabilityMilli?: number;
  /** What a support company does beyond its numbers (see `FormationEffect`), in thousandths. */
  effects?: Partial<Record<FormationEffect, number>>;
}

/**
 * Lasting effects of support companies, summed into the formation, in thousandths:
 * antiAir cuts the enemy's air support against its side, orgRecovery and digIn speed those up,
 * capture adds to the equipment taken from a beaten enemy, attritionCut and casualtyCut cut the
 * strength lost to short supply and in battle, reliability adds to the formation's reliability,
 * and suppression makes it count for more when holding down resistance (military police).
 */
export type FormationEffect = 'antiAir' | 'orgRecovery' | 'digIn' | 'capture' | 'attritionCut' | 'casualtyCut' | 'reliability' | 'suppression';

/** What a design is made of: how many of each battalion and support company. */
export interface Composition {
  battalions: Record<string, number>;
  support: Record<string, number>;
}

export interface DesignRules {
  maxPerCountry: number;
  maxBattalions: number;
  maxSupport: number;
  maxNameLength: number;
  /** Organisation at which a formation loses organisation in battle at the base rate. */
  referenceOrganisation: number;
  /** Organisation, in thousandths, a formation is left with at most after its design changes. */
  relinkOrganisationMilli: number;
}

export interface TrainingRules {
  maxQueue: number;
  maxPerOrder: number;
  /** A formation sent out early needs at least this share of its equipment, in thousandths. */
  minDeployMilli: number;
  /** How the computer recruits. Without it, it trains two divisions at a time and only at war. */
  ai?: {
    /** Divisions it keeps in training at war and at peace. */
    queueAtWar: number;
    queueAtPeace: number;
    /** Divisions it keeps in training at peace once its posture is prepare (it sees war coming). Absent: queueAtPeace. */
    queueAtPrepare?: number;
    /** At peace its army stops at this many divisions per factory (Workshops and Arsenals), in thousandths. */
    peaceFormationsPerFactoryMilli: number;
    /** At peace it leaves this share of its recruitable men uncalled, in thousandths. */
    peaceManpowerReserveMilli: number;
    /** The same share by the country's posture, where it differs: a country preparing for war calls up more of its men. */
    peaceReserveByPostureMilli?: Record<string, number>;
    /** Alarm at which a government of each ideology starts to arm at peace (`default` for the rest). */
    peaceMinAlarmMilli: Record<string, number>;
    /** At war it sends a trained division out with this share of its equipment, in thousandths. */
    deployEarlyMilli: number;
    /**
     * Designs it raises ahead of infantry whenever the store holds everything one needs (tanks
     * and lorries above all), in this order, at most `mobilePerMonth` of each a month. Absent:
     * it only ever trains infantry and its tanks rust in store.
     */
    mobileDesigns?: string[];
    /** The equipment a mobile design waits for before it is trained: the first of these kinds it uses. Absent: everything it needs. */
    mobileKeyEquipment?: string[];
    /** Share of its key equipment, in thousandths, a mobile design waits for before it is trained. Absent: all of it. */
    mobileKeyShareMilli?: number;
    mobilePerMonth?: number;
  };
}

export interface ManpowerRules {
  recruitableShareMilli: number;
  growthYearlyMilli: number;
  /** At war, the yearly growth of the pool, in thousandths of the unmobilised part of the recruitable men (recruitable less manpower less formations serving and training). Absent: growthYearlyMilli only. */
  atWarGrowthYearlyMilli?: number;
  /** In a full war (not a border war), the yearly growth by conscription law (a law's ID), where it beats `atWarGrowthYearlyMilli`. */
  atWarGrowthByLawMilli?: Record<string, number>;
}

/** A country's own Formation design. */
export interface TemplateState extends Composition {
  id: TemplateId;
  owner: CountryId;
  name: string;
}

/** A formation in training, waiting in its country's queue. */
export interface TrainingOrder {
  /** Design it is trained to. */
  template: FormationId;
  /** Where it takes the field. */
  province: ProvinceId;
  /** Days of training left. */
  daysLeft: number;
  /** Equipment it has been given so far, by kind. */
  equipment: Record<string, number>;
}

export const templateId = (n: number): TemplateId => `T${String(n).padStart(7, '0')}`;

/** A design's numbers, worked out from its parts. Throws on a part the rules do not know. */
export function deriveFormation(rules: { battalions: Record<string, PartRule>; support: Record<string, PartRule>; unitTypePriority: string[] }, c: Composition): FormationRule {
  const out: FormationRule = { unitType: '', speedKmPerDay: 0, men: 0, attack: 0, defence: 0, width: 0, equipment: {}, organisation: 0, supplyMilli: 0, trainingDays: 0 };
  let parts = 0, organisation = 0, speed = 0, typeRank = rules.unitTypePriority.length;
  let battalions = 0, hardness = 0, piercing = 0, bestPiercing = 0, fuel = 0, hardAttack = 0, breakthrough = 0, reliability = 0, rated = 0;
  const add = (table: Record<string, PartRule>, counts: Record<string, number>, line: boolean) => {
    for (const id of Object.keys(counts).sort()) {
      const n = counts[id]!;
      const part = table[id];
      if (!part) throw new Error(`Unknown battalion or company ${id}`);
      if (n <= 0) continue;
      out.men += part.men * n;
      out.width += part.width * n;
      out.attack += part.attack * n;
      hardAttack += (part.hardAttack ?? 0) * n;
      for (const key of Object.keys(part.effects ?? {}).sort()) {
        const effects = (out.effects ??= {});
        const k = key as FormationEffect;
        effects[k] = (effects[k] ?? 0) + part.effects![k]! * n;
      }
      out.defence += part.defence * n;
      out.supplyMilli += part.supplyMilli * n;
      organisation += part.organisation * n;
      parts += n;
      fuel += (part.fuelDailyTonnes ?? 0) * n;
      breakthrough += (part.breakthrough ?? 0) * n;
      if (line) {
        battalions += n;
        hardness += (part.hardnessMilli ?? 0) * n;
        piercing += (part.piercingMilli ?? 0) * n;
        if (part.reliabilityMilli !== undefined) { reliability += part.reliabilityMilli * n; rated += n; }
      }
      // A support anti-tank company's guns count towards the formation's best piercing.
      bestPiercing = Math.max(bestPiercing, part.piercingMilli ?? 0);
      if (part.speedKmPerDay > 0) speed = speed === 0 ? part.speedKmPerDay : Math.min(speed, part.speedKmPerDay);
      out.trainingDays = Math.max(out.trainingDays, part.trainingDays);
      for (const kind of Object.keys(part.equipment).sort()) out.equipment[kind] = (out.equipment[kind] ?? 0) + part.equipment[kind]! * n;
      const rank = rules.unitTypePriority.indexOf(part.unitType);
      if (rank >= 0 && rank < typeRank) typeRank = rank;
    }
  };
  add(rules.battalions, c.battalions, true);
  add(rules.support, c.support, false);
  if (battalions > 0) {
    // Support companies count in the average: they are soft, so a tank division with many of them is less armoured.
    out.hardnessMilli = Math.floor(hardness / parts);
    out.piercingMilli = Math.floor((4 * bestPiercing + 6 * Math.floor(piercing / battalions)) / 10);
  }
  if (fuel > 0) out.fuelDailyTonnes = fuel;
  if (hardAttack > 0) out.hardAttack = hardAttack;
  if (breakthrough > 0) out.breakthrough = breakthrough;
  if (rated > 0) out.reliabilityMilli = Math.min(MILLI, Math.floor(reliability / rated) + (out.effects?.reliability ?? 0));
  out.organisation = parts > 0 ? Math.floor(organisation / parts) : 0;
  out.speedKmPerDay = speed;
  out.unitType = rules.unitTypePriority[typeRank] ?? 'infantry';
  out.supplyMilli = Math.max(100, out.supplyMilli);
  return out;
}

const cache = new WeakMap<LandData, WeakMap<TemplateState, FormationRule>>();

/**
 * The numbers of a formation's design: a country's own design, or a standard one.
 * Worked out once per design object; an edit replaces the object, so the answer stays fresh.
 */
export function formationRule(state: GameState, land: LandData, id: FormationId): FormationRule | undefined {
  const template = state.templates[id];
  if (!template) return land.rules.formations[id];
  let forLand = cache.get(land);
  if (!forLand) cache.set(land, (forLand = new WeakMap()));
  let rule = forLand.get(template);
  if (!rule) forLand.set(template, (rule = deriveFormation(land.rules, template)));
  return rule;
}

/** Whether a country may use a design: a standard one, or one of its own. */
export function canUseDesign(state: GameState, land: LandData, country: CountryId, id: FormationId): boolean {
  const template = state.templates[id];
  return template ? template.owner === country : land.rules.standardFormations[id] !== undefined;
}

/** The first technology a country still lacks for a part of a design (tank destroyers, self-propelled guns), or null. */
export function missingTechnology(state: GameState, land: LandData, country: CountryId, id: FormationId): string | null {
  const c: Composition | undefined = state.templates[id] ?? land.rules.standardFormations[id];
  return c ? lackingTechnology(state, land, country, c) : null;
}

/** The first technology a country still lacks for a part of a composition, or null. */
export function lackingTechnology(state: GameState, land: LandData, country: CountryId, c: Composition): string | null {
  const done = state.countries[country]?.research.done ?? [];
  for (const [table, counts] of [[land.rules.battalions, c.battalions], [land.rules.support, c.support]] as const) {
    for (const part of Object.keys(counts).sort()) {
      const needs = table[part]?.requires;
      if (needs && (counts[part] ?? 0) > 0 && !done.includes(needs)) return needs;
    }
  }
  return null;
}

/** What is wrong with a proposed design, or null if it is fine. */
export function checkComposition(land: LandData, name: string, c: Composition): string | null {
  const rules = land.rules.designs;
  if (typeof name !== 'string' || name.trim().length === 0 || name.length > rules.maxNameLength) return `A name must be 1 to ${rules.maxNameLength} characters`;
  if (!c || typeof c.battalions !== 'object' || typeof c.support !== 'object' || c.battalions === null || c.support === null) return 'No battalions given';
  let battalions = 0, support = 0;
  for (const [id, n] of Object.entries(c.battalions)) {
    if (!land.rules.battalions[id]) return `Unknown battalion ${id}`;
    if (!Number.isInteger(n) || n < 0) return 'Battalion counts must be whole numbers, zero or more';
    battalions += n;
  }
  for (const [id, n] of Object.entries(c.support)) {
    if (!land.rules.support[id]) return `Unknown support company ${id}`;
    if (n !== 0 && n !== 1) return 'Each kind of support company can be added once';
    support += n;
  }
  if (battalions === 0) return 'A design needs at least one battalion';
  if (battalions > rules.maxBattalions) return `At most ${rules.maxBattalions} battalions`;
  if (support > rules.maxSupport) return `At most ${rules.maxSupport} support companies`;
  return null;
}

/** Only the parts with a count above zero, in a fixed order, so equal designs are stored alike. */
export function cleanComposition(c: Composition): Composition {
  const keep = (r: Record<string, number>) => {
    const out: Record<string, number> = {};
    for (const id of Object.keys(r).sort()) if (r[id]! > 0) out[id] = r[id]!;
    return out;
  };
  return { battalions: keep(c.battalions), support: keep(c.support) };
}

/** How many formations, on the map and in training, use a design. */
export function designUse(state: GameState, id: FormationId): { field: number; training: number } {
  let field = 0, training = 0;
  for (const uid in state.units) if (state.units[uid]!.formation === id) field++;
  for (const cid in state.countries) for (const order of state.countries[cid]!.training) if (order.template === id) training++;
  return { field, training };
}

export function templateCount(state: GameState, country: CountryId): number {
  let n = 0;
  for (const id in state.templates) if (state.templates[id]!.owner === country) n++;
  return n;
}

/**
 * Moves a formation on the map onto another design. It hands back to the stockpile and the
 * manpower pool what the new design does not need, takes what it is short of from them, and
 * keeps the share of its strength that the scarcest kind of equipment, or men, allow (never
 * more than it had). Its organisation is cut, because the formation has to be reorganised.
 */
export function refit(state: GameState, land: LandData, unit: UnitState, before: FormationRule, after: FormationRule): void {
  const country = state.countries[unit.owner];
  if (!country) return;
  const stock = country.stockpile;
  const kinds = [...new Set([...Object.keys(before.equipment), ...Object.keys(after.equipment)])].sort();
  const pool: Record<string, number> = {};
  for (const kind of kinds) pool[kind] = Math.floor(((before.equipment[kind] ?? 0) * unit.strengthMilli) / MILLI) + (stock[kind] ?? 0);
  const men = Math.floor((before.men * unit.strengthMilli) / MILLI) + country.manpower;
  let strength = unit.strengthMilli;
  for (const kind of kinds) {
    const need = after.equipment[kind] ?? 0;
    if (need > 0) strength = Math.min(strength, Math.floor((pool[kind]! * MILLI) / need));
  }
  if (after.men > 0) strength = Math.min(strength, Math.floor((men * MILLI) / after.men));
  strength = Math.max(1, strength);
  for (const kind of kinds) {
    const left = pool[kind]! - Math.ceil(((after.equipment[kind] ?? 0) * strength) / MILLI);
    if (left > 0) stock[kind] = left;
    else delete stock[kind];
  }
  country.manpower = Math.max(0, men - Math.ceil((after.men * strength) / MILLI));
  unit.strengthMilli = strength;
  unit.organisationMilli = Math.min(unit.organisationMilli, land.rules.designs.relinkOrganisationMilli);
}

/** Share of its equipment a formation in training has, in thousandths: that of its scarcest kind. */
export function equippedMilli(rule: FormationRule, order: TrainingOrder): number {
  let share = MILLI;
  for (const kind of Object.keys(rule.equipment)) {
    const need = rule.equipment[kind]!;
    if (need > 0) share = Math.min(share, Math.floor(((order.equipment[kind] ?? 0) * MILLI) / need));
  }
  return share;
}

/** Whether a country's new formations may take the field in a province: on its own soil or a subject's (Japan's divisions mustered in Manchukuo), while its side holds it. */
export function musterGround(state: GameState, land: LandData, country: CountryId, province: ProvinceId): boolean {
  const ours = (c: CountryId | undefined) => c !== undefined && (c === country || state.countries[c]?.overlord === country);
  return ours(controllerOf(state, land, province)) && ours(state.states[land.state[province] ?? '']?.owner);
}

/** Where a trained formation takes the field: its chosen province, or the capital if that is lost. 0 if neither is held. */
export function deployProvince(state: GameState, land: LandData, country: CountryId, order: TrainingOrder): ProvinceId {
  // The same ground the order was accepted for, and any other the country holds itself.
  if (controllerOf(state, land, order.province) === country || musterGround(state, land, country, order.province)) return order.province;
  const capital = state.countries[country]?.capital ?? 0;
  return capital > 0 && controllerOf(state, land, capital) === country ? capital : 0;
}

/** Sends a formation from the training queue into the field. Returns false if it cannot go yet. */
export function deploy(state: GameState, land: LandData, country: CountryId, index: number): boolean {
  const own = state.countries[country];
  const order = own?.training[index];
  if (!own || !order) return false;
  const rule = formationRule(state, land, order.template);
  if (!rule) return false;
  const province = deployProvince(state, land, country, order);
  const share = equippedMilli(rule, order);
  if (province === 0 || share < land.rules.training.minDeployMilli) return false;
  // Equipment beyond what its strength uses goes back to the stockpile, so nothing is lost.
  for (const kind of Object.keys(order.equipment).sort()) {
    const spare = order.equipment[kind]! - Math.ceil(((rule.equipment[kind] ?? 0) * share) / MILLI);
    if (spare > 0) own.stockpile[kind] = (own.stockpile[kind] ?? 0) + spare;
  }
  // So do the men a formation below full strength leaves at home.
  own.manpower += rule.men - Math.ceil((rule.men * share) / MILLI);
  own.training.splice(index, 1);
  const unit = addUnit(state, country, order.template, province);
  unit.strengthMilli = Math.max(1, share);
  return true;
}

/** Takes a formation out of training, handing back its men and equipment. */
export function cancelTraining(state: GameState, land: LandData, country: CountryId, index: number): void {
  const own = state.countries[country];
  const order = own?.training[index];
  if (!own || !order) return;
  for (const kind of Object.keys(order.equipment).sort()) own.stockpile[kind] = (own.stockpile[kind] ?? 0) + order.equipment[kind]!;
  own.manpower += formationRule(state, land, order.template)?.men ?? 0;
  own.training.splice(index, 1);
}

/**
 * The daily round for recruiting, after the front has been reinforced:
 * - On the first of each month every country's manpower grows as young men come of age.
 * - Each formation in training counts down a day and takes equipment from the stockpile, oldest order first.
 * - A trained formation with all its equipment takes the field.
 */
export function dailyTraining(state: GameState, land: LandData, ids: string[] = sortedIds(state.countries)): void {
  const firstOfMonth = dateFromHour(state.hour).day === 1;
  for (const id of ids) {
    const country = state.countries[id]!;
    if (firstOfMonth && country.recruitable > 0) {
      country.manpower += Math.floor((country.recruitable * land.rules.manpower.growthYearlyMilli) / (12 * MILLI));
      const byLaw = land.rules.manpower.atWarGrowthByLawMilli?.[state.politics[id]?.laws.conscription ?? ''] ?? 0;
      const fullWar = byLaw > 0 && state.conflicts.some((c) => !c.limited && (c.attackers.includes(id) || c.defenders.includes(id)));
      const atWar = Math.max(land.rules.manpower.atWarGrowthYearlyMilli ?? 0, fullWar ? byLaw : 0);
      if (atWar && state.wars.some((w) => w.startsWith(`${id}|`) || w.endsWith(`|${id}`))) {
        // At war, men come forward from those not yet mobilised: never more than are left of the recruitable total.
        let serving = country.manpower;
        for (const uid of sortedIds(state.units)) {
          const unit = state.units[uid]!;
          if (unit.owner === id) serving += formationRule(state, land, unit.formation)?.men ?? 0;
        }
        for (const order of country.training) serving += formationRule(state, land, order.template)?.men ?? 0;
        // The fallen do not come forward again (until the yearly round takes them out of the people).
        const spare = Math.max(0, country.recruitable - serving - (country.fallen ?? 0));
        country.manpower += Math.min(spare, Math.floor((spare * atWar) / (12 * MILLI)));
      }
    }
    if (country.training.length === 0) continue;
    const stock = country.stockpile;
    for (let i = 0; i < country.training.length; i++) {
      const order = country.training[i]!;
      if (order.daysLeft > 0) order.daysLeft -= 1;
      const rule = formationRule(state, land, order.template);
      if (!rule) continue;
      for (const kind of Object.keys(rule.equipment).sort()) {
        const short = rule.equipment[kind]! - (order.equipment[kind] ?? 0);
        const take = Math.min(short, stock[kind] ?? 0);
        if (take <= 0) continue;
        order.equipment[kind] = (order.equipment[kind] ?? 0) + take;
        stock[kind] = stock[kind]! - take;
      }
    }
    for (let i = 0; i < country.training.length; ) {
      const order = country.training[i]!;
      const rule = formationRule(state, land, order.template);
      if (order.daysLeft === 0 && rule && equippedMilli(rule, order) >= MILLI && deploy(state, land, id, i)) continue;
      i++;
    }
  }
}

/** Why a country cannot afford a design in army experience, or null. */
function affordDesign(state: GameState, land: LandData, country: CountryId, before: Composition | undefined, after: Composition): string | null {
  const pools = land.rules.experiencePools;
  const cost = designCost(pools, before, cleanComposition(after));
  return cost * MILLI > poolMilli(state, pools, country, 'army') ? `Needs ${cost} army experience` : null;
}

function payForDesign(state: GameState, land: LandData, country: CountryId, before: Composition | undefined, after: Composition): void {
  const pools = land.rules.experiencePools;
  const cost = designCost(pools, before, cleanComposition(after));
  if (pools && cost > 0) spendExperience(state, pools, country, 'army', cost);
}

/** Player and computer actions on designs and recruiting. Part of `Command` (commands.ts). */
export type FormationCommand =
  /** A new design of the country's own. */
  | { type: 'template.create'; country: CountryId; name: string; battalions: Record<string, number>; support: Record<string, number> }
  /** Changes one of the country's designs. Formations already using it are refitted to it. */
  | { type: 'template.edit'; country: CountryId; template: TemplateId; name: string; battalions: Record<string, number>; support: Record<string, number> }
  /** Deletes one of the country's designs that no formation uses, on the map or in training. */
  | { type: 'template.delete'; country: CountryId; template: TemplateId }
  /** Links a formation on the map to another design, standard or the country's own, and refits it. */
  | { type: 'unit.setTemplate'; country: CountryId; unit: string; template: FormationId }
  /** Starts training `count` formations of a design, to take the field in a province the country holds. */
  | { type: 'training.add'; country: CountryId; template: FormationId; province: ProvinceId; count: number }
  /** Takes the formation at `index` out of the training queue, returning its men and equipment. */
  | { type: 'training.cancel'; country: CountryId; index: number }
  /** Sends a trained formation into the field now with the equipment it has. */
  | { type: 'training.deploy'; country: CountryId; index: number };

type Result = { ok: true } | { ok: false; reason: string };

export function validateFormationCommand(state: GameState, command: FormationCommand, land?: LandData): Result {
  const country = state.countries[command.country]!;
  if (!land) return { ok: false, reason: 'The map is not loaded' };
  switch (command.type) {
    case 'template.create': {
      if (templateCount(state, command.country) >= land.rules.designs.maxPerCountry) return { ok: false, reason: `At most ${land.rules.designs.maxPerCountry} designs` };
      const problem = checkComposition(land, command.name, command) ?? affordDesign(state, land, command.country, undefined, command);
      return problem ? { ok: false, reason: problem } : { ok: true };
    }
    case 'template.edit': {
      const template = state.templates[command.template];
      if (!template || template.owner !== command.country) return { ok: false, reason: 'No such design of yours' };
      const problem = checkComposition(land, command.name, command) ?? affordDesign(state, land, command.country, template, command);
      return problem ? { ok: false, reason: problem } : { ok: true };
    }
    case 'template.delete': {
      const template = state.templates[command.template];
      if (!template || template.owner !== command.country) return { ok: false, reason: 'No such design of yours' };
      const use = designUse(state, command.template);
      if (use.field + use.training > 0) return { ok: false, reason: 'Formations still use this design' };
      return { ok: true };
    }
    case 'unit.setTemplate': {
      const unit = state.units[command.unit];
      if (!unit || unit.owner !== command.country) return { ok: false, reason: 'No such formation' };
      if (!canUseDesign(state, land, command.country, command.template)) return { ok: false, reason: 'No such design' };
      if (unit.formation === command.template) return { ok: false, reason: 'It already uses that design' };
      const lacking = missingTechnology(state, land, command.country, command.template);
      if (lacking) return { ok: false, reason: `Needs the technology ${lacking}` };
      return { ok: true };
    }
    case 'training.add': {
      if (!canUseDesign(state, land, command.country, command.template)) return { ok: false, reason: 'No such design' };
      if (!Number.isInteger(command.count) || command.count < 1 || command.count > land.rules.training.maxPerOrder) return { ok: false, reason: `Train 1 to ${land.rules.training.maxPerOrder} at a time` };
      if (country.training.length + command.count > land.rules.training.maxQueue) return { ok: false, reason: 'The training queue is full' };
      let units = 0;
      for (const id in state.units) if (state.units[id]!.owner === command.country) units++;
      if (units + country.training.length + command.count > land.rules.maxUnitsPerCountry) return { ok: false, reason: 'Your army is at its largest size' };
      if (!Number.isInteger(command.province) || !musterGround(state, land, command.country, command.province)) {
        return { ok: false, reason: 'Formations take the field on your own soil or a subject\'s' };
      }
      const lacking = missingTechnology(state, land, command.country, command.template);
      if (lacking) return { ok: false, reason: `Needs the technology ${lacking}` };
      const men = (formationRule(state, land, command.template)?.men ?? 0) * command.count;
      if (country.manpower < men) return { ok: false, reason: 'Not enough manpower' };
      return { ok: true };
    }
    case 'training.cancel':
      if (!Number.isInteger(command.index) || !country.training[command.index]) return { ok: false, reason: 'No such formation in training' };
      return { ok: true };
    case 'training.deploy': {
      const order = Number.isInteger(command.index) ? country.training[command.index] : undefined;
      if (!order) return { ok: false, reason: 'No such formation in training' };
      if (order.daysLeft > 0) return { ok: false, reason: 'Its training is not finished' };
      const rule = formationRule(state, land, order.template);
      if (!rule || equippedMilli(rule, order) < land.rules.training.minDeployMilli) return { ok: false, reason: 'It has too little equipment to fight' };
      if (deployProvince(state, land, command.country, order) === 0) return { ok: false, reason: 'You hold neither its province nor your capital' };
      return { ok: true };
    }
  }
}

/** Carries out a command already checked by `validateFormationCommand`. */
export function applyFormationCommand(state: GameState, command: FormationCommand, land: LandData): void {
  const country = state.countries[command.country]!;
  switch (command.type) {
    case 'template.create': {
      payForDesign(state, land, command.country, undefined, command);
      state.nextTemplateId += 1;
      const id = templateId(state.nextTemplateId);
      state.templates[id] = { id, owner: command.country, name: command.name.trim(), ...cleanComposition(command) };
      break;
    }
    case 'template.edit': {
      payForDesign(state, land, command.country, state.templates[command.template], command);
      const before = formationRule(state, land, command.template)!;
      // A new object, so the worked-out numbers are worked out afresh.
      state.templates[command.template] = { id: command.template, owner: command.country, name: command.name.trim(), ...cleanComposition(command) };
      const after = formationRule(state, land, command.template)!;
      for (const id of sortedIds(state.units)) {
        const unit = state.units[id]!;
        if (unit.formation === command.template) refit(state, land, unit, before, after);
      }
      break;
    }
    case 'template.delete':
      delete state.templates[command.template];
      break;
    case 'unit.setTemplate': {
      const unit = state.units[command.unit]!;
      const before = formationRule(state, land, unit.formation);
      const after = formationRule(state, land, command.template)!;
      unit.formation = command.template;
      if (before) refit(state, land, unit, before, after);
      break;
    }
    case 'training.add': {
      const rule = formationRule(state, land, command.template)!;
      for (let i = 0; i < command.count; i++) {
        country.manpower -= rule.men;
        country.training.push({ template: command.template, province: command.province, daysLeft: rule.trainingDays, equipment: {} });
      }
      break;
    }
    case 'training.cancel':
      cancelTraining(state, land, command.country, command.index);
      break;
    case 'training.deploy':
      deploy(state, land, command.country, command.index);
      break;
  }
}
