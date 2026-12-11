/**
 * Naval missions, mines and admirals.
 *
 * A fleet can be given a mission over an area of up to a few sea zones. The mission is a game
 * rule, run once a day (`dailyNavalMissions`): it moves the fleet about its area, as an army's
 * plan moves its formations. Players and the computer only change missions by `fleet.*` commands.
 *
 * - patrol: sails from zone to zone through its area and spots enemy fleets there and next door.
 * - strike: waits in port and sails out at enemy fleets spotted in its area that it can take on.
 * - raid: goes where the enemy's convoys pass in its area and sinks more of them.
 * - escort: goes where its own convoys pass in its area and fends off more raiders.
 * - mines: lays mines in the zones of its area with fewest; enemy mines hurt ships and convoys.
 * - sweep: clears enemy mines from its area, worst zone first.
 * - invasion: waits in port and covers its country's sea landings into its area: it counts for
 *   more towards naval superiority off the beach, and the troops come ashore in better order.
 *
 * A fleet on a mission that meets an enemy much stronger than its side breaks off for its base
 * and rests there before taking up the mission again.
 *
 * Admirals lead fleets. Each has a skill from 1 to 5 that adds to the fleet's attack and takes
 * off some of the damage it suffers, grows with days at war at sea, and earns traits from the
 * kind of work the fleet does (battle, raiding, escort, mines, patrol).
 */

import { tally } from './ledger';
import { HOURS_PER_DAY } from './calendar';
import { atWar, type LandData, type SupplyLine } from './land';
import { addShips, baseHolder, damageFleet, type SinkCause, fleetAttack, fleetId, fleetSea, fleetSize, findSeaPath, newFleet, type FleetState, type NavyRules } from './navy';
import type { Command } from './commands';
import { techBonus } from './research';
import { MILLI, sortedIds, type CountryId, type GameState } from './state';
import type { SeaId } from './world';

export type NavalMission = 'none' | 'patrol' | 'strike' | 'raid' | 'escort' | 'mines' | 'sweep' | 'invasion';
export const NAVAL_MISSIONS: readonly NavalMission[] = ['none', 'patrol', 'strike', 'raid', 'escort', 'mines', 'sweep', 'invasion'];

/** What an admiral learns from: a day in battle, or a day at war at sea on a mission of that kind. */
export type SeaWork = 'battle' | 'raid' | 'escort' | 'mines' | 'patrol';
export const SEA_WORK: readonly SeaWork[] = ['battle', 'raid', 'escort', 'mines', 'patrol'];

export interface Admiral {
  /** The admiral's name, from data/history/admirals_1936.csv. */
  name: string;
  /** 1 to 5. */
  skill: number;
  /** Days of each kind of work at war at sea. Absent = none yet. */
  days?: Partial<Record<SeaWork, number>>;
  /** Traits earned, sorted. */
  traits?: string[];
}

/** An admiral on record for a country, from data/history/admirals_1936.csv. */
export interface AdmiralRecord {
  name: string;
  skill: number;
}

/** A trait an admiral earns after enough days of one kind of work, and what it adds, in thousandths. */
export interface AdmiralTraitRule {
  earn: SeaWork;
  days: number;
  attackMilli?: number;
  /** Takes this share off the damage the fleet suffers. */
  defenceMilli?: number;
  raidMilli?: number;
  escortMilli?: number;
  minesMilli?: number;
  /** Spotting: hidden submarines found, in points off their hiding (see `submarineHiddenMilli`). */
  spotMilli?: number;
  /** Zones further a patrol under him sees. */
  spotZones?: number;
}

export interface AdmiralRules {
  /** Attack each level of skill above 1 adds, and damage taken it takes off, in thousandths. */
  skillAttackMilli: number;
  skillDefenceMilli: number;
  /** Raiding and escort each level of skill above 1 adds, in thousandths. */
  skillConvoyMilli: number;
  /** Days at war at sea (all kinds together) at which an admiral reaches skill 2, 3, 4 and 5. */
  skillDays: number[];
  maxTraits: number;
  traits: Record<string, AdmiralTraitRule>;
}

export interface MissionRules {
  /** Most sea zones in one fleet's mission area. */
  maxAreaZones: number;
  /** Raiding and escort on those missions, in thousandths of what any fleet at sea does. */
  raidMilli: number;
  escortMilli: number;
  /** A strike force sails at spotted enemies whose attack is at most this share of its own, in thousandths. */
  strikeOddsMilli: number;
  /** A fleet on a mission breaks off for port when the enemy in its zone has this many times its side's attack, in thousandths. */
  breakOffOddsMilli: number;
  /** Days it then rests in port before taking up the mission again. */
  restDays: number;
  /** How many zones beyond its own a patrolling fleet sees into (only zones of its area). */
  patrolSpotZones: number;
  /**
   * Submarines alone in a sea battle are hard to find: only (1000 - hidden) of the enemy's hits
   * reach them. Each point of the enemy's detection (research `navy.detection`, an escort or
   * patrol mission in the zone, the admiral's spotting) takes a point off hiddenMilli.
   */
  submarineHiddenMilli: number;
  escortDetectionMilli: number;
  patrolDetectionMilli: number;
  /** Detection each level of coastal radar gives in the sea zones off its state, in thousandths. Absent: radar does not find submarines. */
  radarDetectionPerLevelMilli?: number;
  /** Invasion support: a covering fleet's ship power counts this many times towards naval superiority for a landing, in thousandths. */
  invasionSuperiorityMilli?: number;
  /** Organisation troops landing under a covering fleet come ashore with on top, in thousandths. */
  invasionArriveOrgMilli?: number;
}

export interface MineRules {
  /** Most mines one country can have in one sea zone. */
  maxPerZone: number;
  /** Mines laid a day by each ship of these classes on a mine-laying mission. */
  layDaily: Record<string, number>;
  /** Mines cleared a day by each ship of these classes on a sweeping mission. */
  sweepDaily: Record<string, number>;
  /** Damage a fleet of an enemy takes each day in a zone, for every 1,000 mines (and at least a share for any). */
  damagePer1000: number;
  /** Thousandths of a convoy sunk each day on a route through the zone, for every 1,000 mines. */
  convoyPer1000: number;
  /** Mines that break loose and drift away each day, in thousandths of those laid (at least one while any are left). */
  decayDailyMilli: number;
}

/** Whether a fleet's ships could lay mines or sweep them. */
export function canMine(rules: MineRules, fleet: FleetState, kind: 'lay' | 'sweep'): boolean {
  const per = kind === 'lay' ? rules.layDaily : rules.sweepDaily;
  for (const c in fleet.ships) if ((fleet.ships[c] ?? 0) > 0 && (per[c] ?? 0) > 0) return true;
  return false;
}

export const mineKey = (sea: SeaId, country: CountryId) => `${sea}|${country}`;

/** Mines a country has laid in a zone. */
export function minesOf(state: GameState, sea: SeaId, country: CountryId): number {
  return state.mines[mineKey(sea, country)] ?? 0;
}

/** Mines laid in a zone by countries at war with `country`. */
export function enemyMines(state: GameState, sea: SeaId, country: CountryId): number {
  let n = 0;
  for (const key in state.mines) {
    const bar = key.indexOf('|');
    if (Number(key.slice(0, bar)) !== sea) continue;
    const layer = key.slice(bar + 1);
    if (layer !== country && atWar(state, country, layer)) n += state.mines[key]!;
  }
  return n;
}

/* ------------------------------------------------------------------ Admirals */

/** The rule for each trait an admiral has, in his trait order. */
function traitRules(rules: AdmiralRules | undefined, admiral: Admiral | undefined): AdmiralTraitRule[] {
  if (!rules || !admiral?.traits) return [];
  const out: AdmiralTraitRule[] = [];
  for (const id of admiral.traits) { const t = rules.traits[id]; if (t) out.push(t); }
  return out;
}

/** What a fleet's admiral adds, in thousandths: skill above 1 and traits. No admiral, nothing. */
export function admiralBonus(rules: NavyRules | undefined, fleet: FleetState, kind: 'attack' | 'defence' | 'raid' | 'escort' | 'mines' | 'spot'): number {
  const a = rules?.admirals, admiral = fleet.admiral;
  if (!a || !admiral) return 0;
  const above = Math.max(0, admiral.skill - 1);
  let bonus = kind === 'attack' ? above * a.skillAttackMilli
    : kind === 'defence' ? above * a.skillDefenceMilli
    : kind === 'raid' || kind === 'escort' ? above * a.skillConvoyMilli
    : 0;
  for (const t of traitRules(a, admiral)) {
    bonus += (kind === 'attack' ? t.attackMilli : kind === 'defence' ? t.defenceMilli : kind === 'raid' ? t.raidMilli : kind === 'escort' ? t.escortMilli : kind === 'mines' ? t.minesMilli : t.spotMilli) ?? 0;
  }
  return bonus;
}

/** No count of days grows past this, so a game to 2100 stays bounded. */
export const MAX_SEA_DAYS = 100_000;

/** An admiral learns from a day of `work`: his skill grows with all his days, and a trait comes from enough days of its kind. */
export function admiralLearns(rules: AdmiralRules, admiral: Admiral, work: SeaWork): void {
  const days = (admiral.days ??= {});
  days[work] = Math.min(MAX_SEA_DAYS, (days[work] ?? 0) + 1);
  let total = 0;
  for (const w of SEA_WORK) total += days[w] ?? 0;
  while (admiral.skill >= 1 && admiral.skill <= rules.skillDays.length && total >= rules.skillDays[admiral.skill - 1]!) admiral.skill++;
  if ((admiral.traits?.length ?? 0) >= rules.maxTraits) return;
  for (const id of Object.keys(rules.traits).sort()) {
    const trait = rules.traits[id]!;
    if (trait.earn !== work || admiral.traits?.includes(id) || (days[work] ?? 0) < trait.days) continue;
    admiral.traits = [...(admiral.traits ?? []), id].sort();
    break;
  }
}

/** Admirals on record for a country who are not leading one of its fleets now. */
export function freeAdmirals(state: GameState, land: LandData, country: CountryId): AdmiralRecord[] {
  const taken = new Set<string>();
  for (const id in state.fleets) {
    const f = state.fleets[id]!;
    if (f.owner === country && f.admiral) taken.add(f.admiral.name);
  }
  return (land.admirals?.[country] ?? []).filter((a) => !taken.has(a.name));
}

/* ------------------------------------------------------------------ Daily rules */

/** Thousandths of a convoy passing through each zone on a country's supply routes by sea today. */
export function convoyTraffic(table: Map<string, SupplyLine> | undefined, country: CountryId): Map<SeaId, number> {
  const out = new Map<SeaId, number>();
  if (!table) return out;
  for (const key of [...table.keys()].sort()) {
    const line = table.get(key)!;
    if (line.country !== country || line.link !== 'sea' || line.convoys === 0) continue;
    for (const zone of line.route) out.set(zone, (out.get(zone) ?? 0) + line.convoys);
  }
  return out;
}

/** Zones where a country sees enemy fleets today: where it has ships at sea, and around its patrols. */
export function spottedZones(state: GameState, land: LandData, country: CountryId): Set<SeaId> {
  const seen = new Set<SeaId>();
  const rules = land.navy?.missions;
  for (const id of sortedIds(state.fleets)) {
    const f = state.fleets[id]!;
    if (f.owner !== country || f.sea === 0) continue;
    seen.add(f.sea);
    if (f.mission !== 'patrol' || !rules) continue;
    let reach = rules.patrolSpotZones;
    for (const t of traitRules(land.navy?.admirals, f.admiral)) reach += t.spotZones ?? 0;
    const area = new Set(f.area ?? []);
    let frontier = [f.sea];
    for (let d = 0; d < reach; d++) {
      const next: SeaId[] = [];
      for (const at of frontier) for (const n of land.seaNeighbours[at] ?? []) {
        if (!area.has(n) || seen.has(n)) continue;
        seen.add(n);
        next.push(n);
      }
      frontier = next;
    }
  }
  // Coastal radar sees the waters off the states the country holds.
  for (const zone of radarZones(state, land, country).keys()) seen.add(zone);
  return seen;
}

/** Who holds a state: its occupier, or else its owner. */
function holderOf(state: GameState, id: string): CountryId | undefined {
  return state.occupation[id]?.occupier ?? state.states[id]?.owner;
}

/** Sea zones off the coasts of states a country holds with radar, with the best radar level over each. */
export function radarZones(state: GameState, land: LandData, country: CountryId): Map<SeaId, number> {
  const out = new Map<SeaId, number>();
  for (const id of sortedIds(state.states)) {
    const level = state.states[id]!.radar ?? 0;
    if (level <= 0 || holderOf(state, id) !== country) continue;
    for (const zone of land.stateSeas[id] ?? []) if ((out.get(zone) ?? 0) < level) out.set(zone, level);
  }
  return out;
}

/** The best radar level a country has on the coasts of a sea zone. */
export function radarOver(state: GameState, land: LandData, country: CountryId, sea: SeaId): number {
  let best = 0;
  for (const id of land.seaStates?.[sea] ?? []) {
    const level = state.states[id]?.radar ?? 0;
    if (level > best && holderOf(state, id) === country) best = level;
  }
  return best;
}

/** Zones off the coasts where a country's sea landings are being prepared or are going in. */
export function landingZones(state: GameState, land: LandData, country: CountryId): Set<SeaId> {
  const out = new Set<SeaId>();
  for (const l of state.landings ?? []) {
    if (l.by !== 'sea' || state.units[l.unit]?.owner !== country) continue;
    const zone = land.seaOf[l.target] ?? 0;
    if (zone > 0) out.add(zone);
  }
  return out;
}

/** A country's fleets at sea in a zone on an invasion support mission covering it, in ID order. */
export function fleetsOnInvasionSupport(state: GameState, sea: SeaId, country: CountryId): FleetState[] {
  const out: FleetState[] = [];
  for (const id of sortedIds(state.fleets)) {
    const f = state.fleets[id]!;
    if (f.owner === country && f.sea === sea && f.path.length === 0 && f.mission === 'invasion' && (f.area ?? []).includes(sea)) out.push(f);
  }
  return out;
}

/**
 * Extra ship power a country's covering fleets add towards naval superiority for a landing in a
 * zone: their ships' attack (as `seaPower` in landings.ts counts it) times the rule's share less one.
 */
export function invasionSupportPower(state: GameState, land: LandData, country: CountryId, sea: SeaId): number {
  const rules = land.navy;
  const share = rules?.missions?.invasionSuperiorityMilli ?? MILLI;
  if (!rules || share <= MILLI) return 0;
  let power = 0;
  for (const f of fleetsOnInvasionSupport(state, sea, country)) for (const kind in f.ships) power += f.ships[kind]! * (rules.classes[kind]?.attack ?? 0);
  return Math.floor((power * (share - MILLI)) / MILLI);
}

/** Organisation on top that troops landing in a zone get from a covering fleet, in thousandths. */
export function invasionArriveOrgMilli(state: GameState, land: LandData, country: CountryId, sea: SeaId): number {
  const extra = land.navy?.missions?.invasionArriveOrgMilli ?? 0;
  return extra > 0 && fleetsOnInvasionSupport(state, sea, country).length > 0 ? extra : 0;
}

/** Sets a fleet sailing to a zone (or stops it where it is). Returns false when there is no way. */
function sailTo(land: LandData, fleet: FleetState, to: SeaId): boolean {
  const from = fleetSea(land, fleet);
  const path = findSeaPath(land, from, to);
  if (path === null) return false;
  fleet.sea = from;
  fleet.path = path;
  fleet.progressMilli = 0;
  fleet.dockAt = 0;
  return true;
}

/** Sends a fleet home to its base, if its country still holds it. */
export function goHome(state: GameState, land: LandData, fleet: FleetState): void {
  if (fleet.sea === 0 || fleet.dockAt !== 0) return;
  if (state.navalBases[fleet.base] === undefined || baseHolder(state, land.state, fleet.base) !== fleet.owner) return;
  const path = findSeaPath(land, fleet.sea, land.seaOf[fleet.base] ?? 0);
  if (path === null) return;
  fleet.path = path;
  fleet.progressMilli = 0;
  fleet.dockAt = fleet.base;
  if (path.length === 0) { fleet.dockAt = 0; fleet.sea = 0; }
}

/** Picks the zone of the area with the highest score (lowest ID on a tie); 0 when none scores above zero. */
function bestZone(area: ReadonlyArray<SeaId>, score: (zone: SeaId) => number): SeaId {
  let best = 0, top = 0;
  for (const z of area) { const s = score(z); if (s > top) { top = s; best = z; } }
  return best;
}

/**
 * Once a day: fleets carry out their missions. Run after the day's sea battles, so a fleet that
 * fought decides whether to stay; uses the day's supply table for where convoys pass.
 */
export function dailyNavalMissions(state: GameState, land: LandData, table?: Map<string, SupplyLine>): void {
  const rules = land.navy;
  const m = rules?.missions;
  if (!rules || !m) return;
  const today = Math.floor(state.hour / HOURS_PER_DAY);
  // Attack at sea by zone and country, counted once.
  const power = new Map<string, number>();
  for (const id of sortedIds(state.fleets)) {
    const f = state.fleets[id]!;
    if (f.sea === 0) continue;
    const key = `${f.sea}|${f.owner}`;
    power.set(key, (power.get(key) ?? 0) + fleetAttack(rules, f, state));
  }
  const enemyPower = (country: CountryId, zone: SeaId): number => {
    let n = 0;
    for (const [key, p] of power) {
      const bar = key.indexOf('|');
      if (Number(key.slice(0, bar)) !== zone) continue;
      const other = key.slice(bar + 1);
      if (other !== country && atWar(state, country, other)) n += p;
    }
    return n;
  };
  const spotted = new Map<CountryId, Set<SeaId>>();
  const traffic = new Map<CountryId, Map<SeaId, number>>();
  const enemyTraffic = (country: CountryId, zone: SeaId): number => {
    let n = 0;
    for (const other of sortedIds(state.countries)) {
      if (other === country || !atWar(state, country, other)) continue;
      let t = traffic.get(other);
      if (!t) traffic.set(other, (t = convoyTraffic(table, other)));
      n += t.get(zone) ?? 0;
    }
    return n;
  };
  for (const id of sortedIds(state.fleets)) {
    const fleet = state.fleets[id]!;
    const mission = fleet.mission ?? 'none';
    if (mission === 'none') continue;
    const area = fleet.area ?? [];
    if (area.length === 0) continue;
    const country = fleet.owner;
    const war = sortedIds(state.countries).some((c) => c !== country && atWar(state, country, c));
    // Breaking off from a much stronger enemy: home to port, then a rest.
    if (fleet.sea !== 0 && fleet.dockAt === 0 && war) {
      const mine = power.get(`${fleet.sea}|${country}`) ?? 0;
      const theirs = enemyPower(country, fleet.sea);
      if (theirs > 0 && theirs * MILLI > mine * m.breakOffOddsMilli) {
        goHome(state, land, fleet);
        fleet.restUntilDay = today + m.restDays;
        continue;
      }
    }
    if (fleet.dockAt !== 0) continue; // making for port
    if ((fleet.restUntilDay ?? 0) > today) continue;
    if (fleet.restUntilDay !== undefined) delete fleet.restUntilDay;
    if (fleetSize(fleet) === 0) continue;
    const moving = fleet.path.length > 0;
    const at = fleetSea(land, fleet);
    switch (mission) {
      case 'patrol': {
        if (moving) break;
        if (fleet.sea === 0 || !area.includes(fleet.sea)) { sailTo(land, fleet, area[0]!); break; }
        const next = area[(area.indexOf(fleet.sea) + 1) % area.length]!;
        if (next !== fleet.sea) sailTo(land, fleet, next);
        break;
      }
      case 'strike': {
        if (!war) { if (fleet.sea !== 0 && !moving) goHome(state, land, fleet); break; }
        let seen = spotted.get(country);
        if (!seen) spotted.set(country, (seen = spottedZones(state, land, country)));
        const own = fleetAttack(rules, fleet, state);
        // The nearest zone of the area holding a spotted enemy it can take on; lowest ID on a tie.
        let target = 0, best = -1;
        for (const z of area) {
          const theirs = enemyPower(country, z);
          if (theirs <= 0 || !seen.has(z) || theirs * MILLI > own * m.strikeOddsMilli) continue;
          const path = findSeaPath(land, at, z);
          if (path !== null && (best < 0 || path.length < best)) { best = path.length; target = z; }
        }
        if (target !== 0) {
          const end = fleet.path.length > 0 ? fleet.path[fleet.path.length - 1]! : fleet.sea;
          if (end !== target) sailTo(land, fleet, target);
        } else if (fleet.sea !== 0 && !moving && enemyPower(country, fleet.sea) === 0) goHome(state, land, fleet);
        break;
      }
      case 'raid':
      case 'escort': {
        if (moving) break;
        let want: SeaId;
        if (mission === 'raid') want = bestZone(area, (z) => enemyTraffic(country, z));
        else {
          let t = traffic.get(country);
          if (!t) traffic.set(country, (t = convoyTraffic(table, country)));
          const own = t;
          want = bestZone(area, (z) => own.get(z) ?? 0);
        }
        if (want === 0) want = fleet.sea !== 0 && area.includes(fleet.sea) ? fleet.sea : area[0]!;
        if (want !== fleet.sea) sailTo(land, fleet, want);
        break;
      }
      case 'invasion': {
        if (!war) { if (fleet.sea !== 0 && !moving) goHome(state, land, fleet); break; }
        // The nearest zone of the area off a beach where the country's troops are about to land.
        const beaches = landingZones(state, land, country);
        let target = 0, best = -1;
        for (const z of area) {
          if (!beaches.has(z)) continue;
          const path = findSeaPath(land, at, z);
          if (path !== null && (best < 0 || path.length < best)) { best = path.length; target = z; }
        }
        if (target !== 0) {
          const end = fleet.path.length > 0 ? fleet.path[fleet.path.length - 1]! : fleet.sea;
          if (end !== target) sailTo(land, fleet, target);
        } else if (fleet.sea !== 0 && !moving) goHome(state, land, fleet);
        break;
      }
      case 'mines':
      case 'sweep': {
        if (moving) break;
        const mines = rules.mines;
        if (!mines) break;
        let want: SeaId;
        if (mission === 'mines') {
          // The zone of the area with the fewest of its own mines, while any has room.
          want = bestZone(area, (z) => mines.maxPerZone - minesOf(state, z, country));
        } else want = bestZone(area, (z) => enemyMines(state, z, country));
        if (want === 0) want = fleet.sea !== 0 && area.includes(fleet.sea) ? fleet.sea : area[0]!;
        if (want !== fleet.sea) sailTo(land, fleet, want);
        break;
      }
    }
  }
}

/**
 * Once a day: mine-layers lay, sweepers sweep, enemy mines strike the fleets in their zones, and
 * some mines drift away. Mines count towards raiding on convoy routes (`raidTable` in land.ts).
 */
export function dailyMines(state: GameState, land: LandData): void {
  const rules = land.navy;
  const mines = rules?.mines;
  if (!rules || !mines) return;
  for (const id of sortedIds(state.fleets)) {
    const fleet = state.fleets[id]!;
    if (fleet.sea === 0 || fleet.path.length > 0) continue;
    if (fleet.mission === 'mines' && fleet.area?.includes(fleet.sea)) {
      let laid = 0;
      for (const c in fleet.ships) laid += (fleet.ships[c] ?? 0) * (mines.layDaily[c] ?? 0);
      laid = Math.floor((laid * (MILLI + admiralBonus(rules, fleet, 'mines'))) / MILLI);
      const key = mineKey(fleet.sea, fleet.owner);
      const now = state.mines[key] ?? 0;
      const add = Math.min(laid, mines.maxPerZone - now);
      if (add > 0) { state.mines[key] = now + add; tally('mines.laid', fleet.owner, add); }
    }
    if (fleet.mission === 'sweep' && fleet.area?.includes(fleet.sea)) {
      let swept = 0;
      for (const c in fleet.ships) swept += (fleet.ships[c] ?? 0) * (mines.sweepDaily[c] ?? 0);
      swept = Math.floor((swept * (MILLI + admiralBonus(rules, fleet, 'mines'))) / MILLI);
      // Enemy mines in the zone, layer by layer in ID order.
      for (const key of Object.keys(state.mines).sort()) {
        if (swept <= 0) break;
        const bar = key.indexOf('|');
        if (Number(key.slice(0, bar)) !== fleet.sea) continue;
        const layer = key.slice(bar + 1);
        if (layer === fleet.owner || !atWar(state, fleet.owner, layer)) continue;
        const take = Math.min(swept, state.mines[key]!);
        state.mines[key]! -= take;
        swept -= take;
        tally('mines.swept', fleet.owner, take);
        if (state.mines[key] === 0) delete state.mines[key];
      }
    }
  }
  // Enemy mines strike fleets at sea in their zones, whether under way or not.
  for (const id of sortedIds(state.fleets)) {
    const fleet = state.fleets[id]!;
    if (fleet.sea === 0) continue;
    const n = enemyMines(state, fleet.sea, fleet.owner);
    if (n <= 0) continue;
    const hits = Math.max(1, Math.floor((n * mines.damagePer1000) / 1000));
    damageWithDefence(rules, fleet, hits, 'mines');
    if (fleetSize(fleet) === 0) delete state.fleets[id];
  }
  for (const key of Object.keys(state.mines).sort()) {
    const n = state.mines[key]!;
    const drift = Math.max(1, Math.floor((n * mines.decayDailyMilli) / MILLI));
    if (n - drift <= 0) delete state.mines[key];
    else state.mines[key] = n - drift;
  }
}

/** Raiding strength mines give a country in a zone, in thousandths of a convoy a day. */
export function mineRaidMilli(rules: NavyRules, state: GameState, sea: SeaId, country: CountryId): number {
  const n = minesOf(state, sea, country);
  return rules.mines && n > 0 ? Math.floor((n * rules.mines.convoyPer1000) / 1000) : 0;
}

/**
 * Damage to a fleet, less what its admiral's skill and traits take off. Returns the damage left
 * over once the fleet is gone, as the enemy dealt it.
 */
export function damageWithDefence(rules: NavyRules, fleet: FleetState, hits: number, cause: SinkCause = 'battle'): number {
  const def = Math.min(MILLI - 1, Math.max(0, admiralBonus(rules, fleet, 'defence')));
  const taken = Math.floor((hits * (MILLI - def)) / MILLI);
  const left = damageFleet(rules, fleet, taken, rules.battle.targetOrder, cause);
  return def > 0 ? Math.floor((left * MILLI) / (MILLI - def)) : left;
}


/** How hidden a side made only of submarines is in a sea battle, in thousandths, against the detection of its enemies there. */
export function submarineHiddenMilli(state: GameState, land: LandData, sea: SeaId, fleets: ReadonlyArray<FleetState>, enemies: ReadonlyArray<CountryId>): number {
  const rules = land.navy;
  const m = rules?.missions;
  if (!rules || !m || m.submarineHiddenMilli <= 0 || fleets.length === 0) return 0;
  for (const f of fleets) for (const c in f.ships) if ((f.ships[c] ?? 0) > 0 && rules.classes[c]?.role !== 'submarine') return 0;
  let detection = 0;
  for (const enemy of enemies) {
    let d = techBonus(state, enemy, 'navy.detection');
    for (const id of sortedIds(state.fleets)) {
      const f = state.fleets[id]!;
      if (f.owner !== enemy || f.sea !== sea) continue;
      let extra = admiralBonus(rules, f, 'spot');
      if (f.mission === 'escort') extra += m.escortDetectionMilli;
      if (f.mission === 'patrol') extra += m.patrolDetectionMilli;
      d = Math.max(d, techBonus(state, enemy, 'navy.detection') + extra);
    }
    // Coastal radar catches submarines running on the surface near the shore.
    if (m.radarDetectionPerLevelMilli) d += radarOver(state, land, enemy, sea) * m.radarDetectionPerLevelMilli;
    detection = Math.max(detection, d);
  }
  return Math.max(0, m.submarineHiddenMilli - detection);
}

/** Days of work an admiral learns from today, by fleet: battle for fleets in a sea battle, else its mission's kind at war at sea. */
export function dailyAdmirals(state: GameState, land: LandData, inBattle: ReadonlySet<string>): void {
  const a = land.navy?.admirals;
  if (!a) return;
  for (const id of sortedIds(state.fleets)) {
    const fleet = state.fleets[id]!;
    if (!fleet.admiral || fleet.sea === 0) continue;
    let work: SeaWork | undefined;
    if (inBattle.has(id)) work = 'battle';
    else {
      const war = sortedIds(state.countries).some((c) => c !== fleet.owner && atWar(state, fleet.owner, c));
      if (!war) continue;
      const mission = fleet.mission ?? 'none';
      work = mission === 'raid' ? 'raid' : mission === 'escort' ? 'escort' : mission === 'mines' || mission === 'sweep' ? 'mines' : mission === 'patrol' || mission === 'strike' ? 'patrol' : undefined;
    }
    if (work) admiralLearns(a, fleet.admiral, work);
  }
}

/* ------------------------------------------------------------------ Orders */

type FleetOrder = Extract<Command, { type: 'fleet.mission' | 'fleet.admiral' | 'fleet.split' | 'fleet.merge' }>;

/** Takes a fleet off its mission, as when it is sailed or rebased by hand. */
export function endMission(fleet: FleetState): void {
  delete fleet.mission;
  delete fleet.area;
  delete fleet.restUntilDay;
}

/** Whether two fleets lie in the same place: the same port, or stopped in the same sea zone. */
export function samePlace(a: FleetState, b: FleetState): boolean {
  if (a.path.length > 0 || b.path.length > 0 || a.dockAt !== 0 || b.dockAt !== 0) return false;
  return a.sea === 0 ? b.sea === 0 && a.base === b.base : a.sea === b.sea;
}

/** Why a fleet order cannot be carried out, or '' when it can. */
export function checkFleetOrder(state: GameState, land: LandData | undefined, command: FleetOrder): string {
  const fleet = state.fleets[command.fleet];
  if (!fleet || fleet.owner !== command.country) return 'No such fleet';
  const rules = land?.navy;
  if (!land || !rules) return 'The map is not loaded';
  if (command.type !== 'fleet.admiral' && fleet.refitting) return 'The fleet is in the yards for a refit';
  switch (command.type) {
    case 'fleet.mission': {
      if (!NAVAL_MISSIONS.includes(command.mission)) return 'Unknown mission';
      if (!Array.isArray(command.area)) return 'No mission area';
      if (command.mission === 'none') return command.area.length === 0 ? '' : 'A fleet with no mission has no area';
      const m = rules.missions;
      if (!m) return 'Naval missions are not in these rules';
      if (command.area.length === 0) return 'Pick at least one sea zone for the mission';
      if (command.area.length > m.maxAreaZones) return `A mission covers at most ${m.maxAreaZones} sea zones`;
      if (new Set(command.area).size !== command.area.length) return 'A sea zone is listed twice';
      const from = fleetSea(land, fleet);
      if (from === 0) return 'The fleet\'s base has no way out to sea';
      for (const z of command.area) {
        if (!Number.isInteger(z) || z <= 0 || z >= land.seaNeighbours.length) return 'No such sea zone';
        if (findSeaPath(land, from, z) === null) return 'The fleet cannot reach every zone of that area';
      }
      if ((command.mission === 'mines' || command.mission === 'sweep') && (!rules.mines || !canMine(rules.mines, fleet, command.mission === 'mines' ? 'lay' : 'sweep'))) {
        return command.mission === 'mines' ? 'None of the fleet\'s ships can lay mines' : 'None of the fleet\'s ships can sweep mines';
      }
      return '';
    }
    case 'fleet.admiral': {
      if (command.name === '') return fleet.admiral ? '' : 'The fleet has no admiral';
      if (!(land.admirals?.[command.country] ?? []).some((a) => a.name === command.name)) return 'No such admiral';
      if (fleet.admiral?.name === command.name) return 'He already leads this fleet';
      return '';
    }
    case 'fleet.split': {
      let moved = 0;
      for (const kind of Object.keys(command.ships)) {
        const n = command.ships[kind]!;
        if (!Number.isInteger(n) || n < 0) return 'Ship counts must be whole numbers';
        if (n > (fleet.ships[kind] ?? 0)) return 'The fleet does not have those ships';
        moved += n;
      }
      if (moved === 0) return 'Pick ships to split off';
      if (moved >= fleetSize(fleet)) return 'Leave at least one ship in the fleet';
      if (fleet.path.length > 0 || fleet.dockAt !== 0) return 'A fleet under way cannot split';
      let owned = 0;
      for (const id in state.fleets) if (state.fleets[id]!.owner === command.country) owned++;
      if (owned >= rules.maxFleetsPerCountry) return `A country has at most ${rules.maxFleetsPerCountry} fleets`;
      return '';
    }
    case 'fleet.merge': {
      const into = state.fleets[command.into];
      if (!into || into.owner !== command.country) return 'No such fleet';
      if (into.refitting) return 'The fleet is in the yards for a refit';
      if (into.id === fleet.id) return 'A fleet cannot join itself';
      if (!samePlace(fleet, into)) return 'The fleets must be in the same place and not under way';
      return '';
    }
  }
}

/** Carries out a fleet order already checked. */
export function applyFleetOrder(state: GameState, land: LandData, command: FleetOrder): void {
  const fleet = state.fleets[command.fleet]!;
  switch (command.type) {
    case 'fleet.mission':
      if (command.mission === 'none') { endMission(fleet); break; }
      fleet.mission = command.mission;
      fleet.area = [...command.area];
      delete fleet.restUntilDay;
      break;
    case 'fleet.admiral': {
      if (command.name === '') { delete fleet.admiral; break; }
      // He leaves the fleet he leads now, with his record; else he comes from the list on record.
      let admiral: Admiral | undefined;
      for (const id of sortedIds(state.fleets)) {
        const other = state.fleets[id]!;
        if (other.owner === command.country && other.admiral?.name === command.name) { admiral = other.admiral; delete other.admiral; }
      }
      if (!admiral) {
        const record = (land.admirals?.[command.country] ?? []).find((a) => a.name === command.name)!;
        admiral = { name: record.name, skill: Math.max(1, Math.min(5, record.skill)) };
      }
      fleet.admiral = admiral;
      break;
    }
    case 'fleet.split': {
      state.nextFleetId += 1;
      const id = fleetId(state.nextFleetId);
      const ships: Record<string, number> = {};
      for (const kind of Object.keys(command.ships).sort()) {
        const n = command.ships[kind]!;
        if (n <= 0) continue;
        ships[kind] = n;
        fleet.ships[kind]! -= n;
        if (fleet.ships[kind] === 0) delete fleet.ships[kind];
      }
      const part = newFleet(id, fleet.owner, fleet.base, ships);
      part.sea = fleet.sea;
      // The ships split off keep the research they carry.
      if (fleet.fitted) for (const kind of Object.keys(ships)) if (fleet.fitted[kind] !== undefined) (part.fitted ??= {})[kind] = fleet.fitted[kind]!;
      if (fleet.fitted) for (const kind of Object.keys(fleet.fitted)) if (!fleet.ships[kind]) delete fleet.fitted[kind];
      // Carrier aircraft missing go with the carriers, share for share.
      const carriers = (fleet.ships.carrier ?? 0) + (ships.carrier ?? 0);
      if (fleet.planesLost && ships.carrier && carriers > 0) {
        const lost = Math.floor((fleet.planesLost * ships.carrier) / carriers);
        if (lost > 0) { part.planesLost = lost; fleet.planesLost -= lost; }
        if (fleet.planesLost <= 0) delete fleet.planesLost;
      }
      state.fleets[id] = part;
      break;
    }
    case 'fleet.merge': {
      const into = state.fleets[command.into]!;
      for (const kind of Object.keys(fleet.ships).sort()) addShips(into, kind, fleet.ships[kind]!, fleet.fitted?.[kind]);
      into.damage += fleet.damage;
      if (fleet.planesLost) into.planesLost = (into.planesLost ?? 0) + fleet.planesLost;
      if (!into.admiral && fleet.admiral) into.admiral = fleet.admiral;
      delete state.fleets[fleet.id];
      break;
    }
  }
}
