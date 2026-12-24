// The twin war: two equal made-up countries on a made-up map, with no history, events, Agendas,
// factions or navies. Nothing but how armies move, hold a front and fight, so a fault seen here is a
// fault of the engine and not of a country's data. The map is a grid of six-sided provinces about 100 km
// apart (as in Germany, France and Poland), the same seen from either end.
//
// `WarWatch` measures any war (this one, or two countries in a saved world) by the same yardsticks:
// who marches, who fights, who is anywhere near the front, how long battles last, how often armies are
// given another front, and how well they are fed.
import { RULES } from '../../src/game/setup';
import {
  GameSession,
  HOURS_PER_DAY,
  MILLI,
  atWar,
  buildLandData,
  controllerOf,
  createInitialState,
  grantStartingResearch,
  hourOfYear,
  holdersOf,
  openWar,
  setDiary,
  sortedIds,
  supplyOf,
  supplyTable,
  type EconomyRules,
  type GameState,
  type LandData,
  type Terrain,
  type WorldMap,
} from '../../src/sim';
import type { World } from './world';

export const WEST = 'AAA', EAST = 'BBB';

export interface TwinOptions {
  seed: number;
  /** Provinces across and up. Both even. */
  width?: number;
  height?: number;
  /** Formations of each side: infantry and armour. */
  infantry?: number;
  armour?: number;
  /** Times as many formations for the west (thousandths). */
  westMilli?: number;
  /** Ground: open plains only, or a mirrored mix with hills, forest and marsh. */
  ground?: 'plains' | 'mixed';
  infrastructure?: number;
  /** The war begins on the first day (default), or never. */
  war?: boolean;
}

const KM = 100;

/** The made-up map: the same from either end (turned half round). */
export function twinMap(width: number, height: number, ground: 'plains' | 'mixed'): WorldMap {
  const id = (c: number, r: number) => r * width + c + 1;
  const inside = (c: number, r: number) => c >= 0 && c < width && r >= 0 && r < height;
  const stateOf = (c: number, r: number) => `${c < width / 2 ? WEST : EAST}-${String((r >> 1) * (width >> 1) + (c >> 1) + 1).padStart(3, '0')}`;
  // A fixed scatter, the same on every run and turned half round for the other side.
  const terrain = (c: number, r: number): Terrain => {
    if (ground === 'plains') return 'plains';
    const [x, y] = c < width / 2 ? [c, r] : [width - 1 - c, height - 1 - r];
    const n = (x * 7 + y * 13 + x * y * 3) % 17;
    return n < 3 ? 'forest' : n < 5 ? 'hills' : n === 5 ? 'marsh' : 'plains';
  };
  const provinces: WorldMap['provinces'] = [];
  const states = new Map<string, WorldMap['states'][number]>();
  for (let r = 0; r < height; r++) for (let c = 0; c < width; c++) {
    const odd = r % 2;
    const near = [[c - 1, r], [c + 1, r], [c - 1 + odd, r - 1], [c + odd, r - 1], [c - 1 + odd, r + 1], [c + odd, r + 1]].filter(([x, y]) => inside(x!, y!)).map(([x, y]) => id(x!, y!)).sort((a, b) => a - b);
    const s = stateOf(c, r);
    provinces.push({ id: id(c, r), state: s, x: c * 10 + 5 * odd, y: r * 9, area: 100, coastal: false, terrain: terrain(c, r), neighbours: near, km: near.map(() => KM), rivers: [], sea: 0 });
    const known = states.get(s);
    if (known) known.provinces.push(id(c, r));
    else states.set(s, { id: s, name: s, country: s.slice(0, 3), provinces: [id(c, r)], lon: Math.round((c - width / 2) * 140), lat: 5000 - r * 80, builtUp: 1 });
  }
  return { note: 'made up', borders: 'none', width: width * 10 + 10, height: height * 9 + 9, projection: { type: 'none', latTop: 60 }, countries: [WEST, EAST].map((c) => ({ id: c, name: c, colour: [100, 100, 100] as [number, number, number] })), states: [...states.values()].sort((a, b) => (a.id < b.id ? -1 : 1)), provinces, seas: [] };
}

/** The rule books without history: no events, Agendas, anchors or campaign plans. */
function plainRules(): EconomyRules {
  const strategy = RULES.strategy ? { ...RULES.strategy, campaigns: undefined, theatres: undefined, countries: {} } : undefined;
  return { ...RULES, agendas: undefined, anchors: undefined, strategy } as EconomyRules;
}

export function twinWar(world: World, o: TwinOptions): { session: GameSession; land: LandData } {
  const width = o.width ?? 24, height = o.height ?? 16;
  const map = twinMap(width, height, o.ground ?? 'mixed');
  const { land: real } = world;
  const land = buildLandData(map, real.rules, real.terrainRules, undefined, real.air, { peace: real.peace });
  land.politicsRules = real.politicsRules;
  const id = (c: number, r: number) => r * width + c + 1;
  const infantry = o.infantry ?? 80, armour = o.armour ?? 8;
  const units: { owner: string; formation: string; province: number }[] = [];
  for (const owner of [WEST, EAST]) {
    const share = owner === WEST ? (o.westMilli ?? MILLI) : MILLI;
    const count = { infantry: Math.round((infantry * share) / MILLI), armour: Math.round((armour * share) / MILLI) };
    let k = 0;
    for (const formation of ['infantry', 'armour'] as const) for (let i = 0; i < count[formation]; i++, k++) {
      // Along the border first, then the row behind it, evenly from top to bottom.
      const deep = Math.floor(k / height) % 2, r = k % height;
      const c = width / 2 - 1 - deep;
      units.push({ owner, formation, province: owner === WEST ? id(c, r) : id(width - 1 - c, height - 1 - r) });
    }
  }
  const resources = { coal: 200, steel: 60, oil: 20, aluminium: 5, rubber: 5, tungsten: 3, chromium: 5 };
  const stock = { coal: 1e8, steel: 1e8, oil: 1e8, aluminium: 1e7, rubber: 1e7, tungsten: 1e7, chromium: 1e7 };
  const airfields = map.states.map((s) => ({ state: s.id, level: 3 }));
  const wings = [WEST, EAST].flatMap((owner) => {
    const bases = map.states.filter((s) => s.country === owner);
    return ['fighter', 'fighter', 'fighter', 'close_support', 'close_support'].map((type, i) => ({ owner, type, planes: 100, base: bases[Math.floor(((2 * i + 1) * bases.length) / 10)]!.id }));
  });
  const state = createInitialState({
    seed: o.seed,
    countries: [WEST, EAST].map((c) => ({ id: c, name: c, capital: c === WEST ? id(2, height / 2) : id(width - 3, height / 2 - 1), manpower: 1_500_000, recruitable: 3_000_000, resourceStock: stock, stockpile: { infantry_kit: 20000, artillery: 1000, support_kit: 800, motor_transport: 1500, light_tank: 600, fighter: 200, close_support: 100 } })),
    states: map.states.map((s) => ({ id: s.id, owner: s.country, workshops: 1, arsenals: 1, infrastructure: o.infrastructure ?? 3, slots: 6, resources, population: 1_200_000, births: 190, deaths: 118 })),
    units,
    airfields,
    wings,
    politics: { alarmMilli: 1000, countries: [WEST, EAST].map((country) => ({ country, ideology: 'authoritarian', popularity: { authoritarian: 1000 }, stabilityMilli: 700, warSupportMilli: 700, laws: { conscription: 'limited', economy: 'war', trade: 'closed' }, nextElectionDay: -1 })) } as never,
  });
  grantStartingResearch(state, RULES.research!);
  // The first of May 1936: good weather for the first campaign.
  state.hour = hourOfYear(1936) + 121 * HOURS_PER_DAY;
  if (o.war !== false) openWar(state, WEST, EAST);
  const session = new GameSession(state, plainRules(), land);
  session.aiCountries = [WEST, EAST];
  return { session, land };
}

/** What a war looked like over a stretch of days. Shares are of formation-days (0 to 1). */
export interface WarFigures {
  /** Days of war watched: the watch stops when the sides are at peace. */
  days: number;
  formations: number;
  /** Walking or riding over their own side's ground. */
  marching: number;
  /** Going into enemy ground, or in a battle there. */
  attacking: number;
  /** In a battle as attackers or defenders. */
  inBattle: number;
  /** Standing in a province that touches the enemy. */
  atFront: number;
  /** Within three provinces of the enemy. */
  nearFront: number;
  /** Fed less than half of what they need, and the average share fed. */
  hungry: number;
  fed: number;
  /** Times an army was given another front, for every 30 days an army stood. */
  redraws: number;
  /** Provinces of a sector that changed, a day and army (thousandths of the sector). */
  sectorChurn: number;
  /** The part of that churn that is a jump: ground still on the border, taken from one army while it stood there. */
  jumped: number;
  /** Army-days with no stretch of its own (the whole border), as a share: such an army can wander from end to end and no jump is counted. */
  whole: number;
  battles: number;
  battleHours: { median: number; mean: number; p90: number };
  /** Battles the attackers won, as a share. */
  won: number;
  /** Formations lost for good. */
  lost: Record<string, number>;
  taken: Record<string, number>;
}

/** Follows a war hour by hour. Call `hour()` after every hour played. */
export class WarWatch {
  private live = new Map<number, { began: number; seen: number; holder: string }>();
  private hoursOf: number[] = [];
  private wins = 0;
  private sums = { unitDays: 0, marching: 0, attacking: 0, inBattle: 0, atFront: 0, nearFront: 0, hungry: 0, fed: 0, armyDays: 0, redraws: 0, churn: 0, jumped: 0, whole: 0 };
  private days = 0;
  private before: Set<string>;
  private readonly sectors = new Map<string, string>();
  /** Units lost (gone from the map) by owner. */
  readonly lost: Record<string, number> = {};
  private owners = new Map<string, string>();
  private startHeld: Record<string, number>;

  constructor(private readonly session: GameSession, private readonly land: LandData, private readonly sides: readonly string[]) {
    this.before = new Set(this.mine());
    for (const id of this.before) this.owners.set(id, session.state.units[id]!.owner);
    this.startHeld = this.heldNow();
  }

  private mine(): string[] {
    return sortedIds(this.session.state.units).filter((id) => this.sides.includes(this.session.state.units[id]!.owner));
  }

  private heldNow(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const h of holdersOf(this.session.state, this.land)) if (this.sides.includes(h)) out[h] = (out[h] ?? 0) + 1;
    return out;
  }

  hour(): void {
    const { state } = this.session;
    // A battle is kept in `fortunes` from its first hour to its last.
    const now = state.fortunes ?? {};
    for (const key in now) {
      const p = Number(key), known = this.live.get(p);
      if (known) known.seen = state.hour;
      else {
        const holder = controllerOf(state, this.land, p) ?? '';
        if (this.sides.includes(holder)) this.live.set(p, { began: state.hour, seen: state.hour, holder });
      }
    }
    for (const [p, b] of [...this.live]) {
      // Broken off and taken up again within the half day is one battle.
      if (now[p] || state.hour - b.seen < 12) continue;
      this.hoursOf.push(b.seen - b.began + 1);
      // Won once the defenders are gone, whether or not the attackers have marched in yet.
      const stands = Object.values(state.units).some((u) => u.province === p && this.sides.some((o) => o !== b.holder && atWar(state, o, u.owner)));
      if (controllerOf(state, this.land, p) !== b.holder || !stands) this.wins++;
      this.live.delete(p);
    }
    if (state.hour % HOURS_PER_DAY === 12) this.day();
  }

  private day(): void {
    const { state } = this.session, { land, sums } = this;
    this.days++;
    const held = holdersOf(state, land);
    const ids = this.mine();
    const now = new Set(ids);
    for (const id of this.before) if (!now.has(id)) { const o = this.owners.get(id)!; this.lost[o] = (this.lost[o] ?? 0) + 1; }
    for (const id of ids) this.owners.set(id, state.units[id]!.owner);
    this.before = now;
    const table = supplyTable(state, land, new Set(this.sides));
    for (const side of this.sides) {
      const foes = this.sides.filter((s) => s !== side && atWar(state, side, s));
      // Hops from enemy ground, up to four, over any ground.
      const hops = new Map<number, number>();
      let ring: number[] = [];
      for (let p = 1; p < held.length; p++) if (foes.includes(held[p]!)) { hops.set(p, 0); ring.push(p); }
      for (let d = 1; d <= 3; d++) {
        const next: number[] = [];
        for (const p of ring) for (const n of land.neighbours[p]!) if (!hops.has(n)) { hops.set(n, d); next.push(n); }
        ring = next;
      }
      for (const id of ids) {
        const u = state.units[id]!;
        if (u.owner !== side) continue;
        sums.unitDays++;
        const into = u.path[0];
        const attack = into !== undefined && foes.includes(held[into]!);
        if (attack) sums.attacking++;
        else if (into !== undefined) sums.marching++;
        if (state.hour - u.lastCombatHour <= 1 && u.lastCombatHour >= 0) sums.inBattle++;
        const far = hops.get(u.province);
        if (far !== undefined && far <= 1) sums.atFront++;
        if (far !== undefined) sums.nearFront++;
        const fed = supplyOf(table, land, u);
        sums.fed += Math.min(MILLI, fed) / MILLI;
        if (fed < 500) sums.hungry++;
      }
    }
    for (const id of sortedIds(state.armies)) {
      const a = state.armies[id]!;
      if (!this.sides.includes(a.owner) || a.plan !== 'front' || a.units.length === 0) continue;
      sums.armyDays++;
      if (a.sector.length === 0) sums.whole++;
      const sector = [...a.sector].sort().join(' '), was = this.sectors.get(id);
      if (was !== undefined && was !== sector) {
        const old = new Set(was.split(' ')), fresh = sector.split(' ');
        const gone = [...old].filter((s) => !fresh.includes(s)).length;
        sums.churn += gone / Math.max(1, old.size);
        // Gone because the war moved on is as it should be; gone while the enemy is still there is a jump.
        const foes = this.sides.filter((x) => x !== a.owner && atWar(state, a.owner, x));
        const border = (st: string) => (land.provincesOfState[st] ?? []).some((p) => held[p] === a.owner && land.neighbours[p]!.some((n) => foes.includes(held[n]!)));
        sums.jumped += [...old].filter((x) => x !== '' && !fresh.includes(x) && fresh[0] !== '' && border(x)).length / Math.max(1, old.size);
      }
      this.sectors.set(id, sector);
    }
  }

  /** Counts armies given another front. Hand it every command as it is applied. */
  command(type: string, country: string): void {
    if (type === 'army.front' && this.sides.includes(country)) this.sums.redraws++;
  }

  figures(): WarFigures {
    const { sums } = this;
    const n = Math.max(1, sums.unitDays), hours = [...this.hoursOf].sort((a, b) => a - b);
    const at = (q: number) => hours[Math.min(hours.length - 1, Math.floor(q * hours.length))] ?? 0;
    const end = this.heldNow();
    const taken: Record<string, number> = {};
    for (const s of this.sides) taken[s] = (end[s] ?? 0) - (this.startHeld[s] ?? 0);
    return {
      days: this.days,
      formations: Math.round(sums.unitDays / Math.max(1, this.days)),
      marching: sums.marching / n, attacking: sums.attacking / n, inBattle: sums.inBattle / n, atFront: sums.atFront / n, nearFront: sums.nearFront / n, hungry: sums.hungry / n, fed: sums.fed / n,
      redraws: (sums.redraws * 30) / Math.max(1, sums.armyDays),
      sectorChurn: (1000 * sums.churn) / Math.max(1, sums.armyDays),
      jumped: (1000 * sums.jumped) / Math.max(1, sums.armyDays),
      whole: sums.whole / Math.max(1, sums.armyDays),
      battles: hours.length,
      battleHours: { median: at(0.5), mean: Math.round(hours.reduce((a, b) => a + b, 0) / Math.max(1, hours.length)), p90: at(0.9) },
      won: this.wins / Math.max(1, hours.length),
      lost: this.lost,
      taken,
    };
  }
}

/** Plays a war for some days and measures it. `rounds` sums the diary's account of what attacking armies' formations did. */
export function watchWar(session: GameSession, land: LandData, sides: readonly string[], days: number): { figures: WarFigures; rounds: Record<string, number>; msPerDay: number } {
  const watch = new WarWatch(session, land, sides);
  const rounds: Record<string, number> = {};
  setDiary({ note: (_h, country, _s, code, data) => {
    if (code !== 'exec.round' || !sides.includes(country)) return;
    for (const k in data) if (k !== 'target') rounds[k] = (rounds[k] ?? 0) + Number(data[k]);
  } });
  session.onCommand = (command, ok) => { if (ok) watch.command(command.type, (command as { country?: string }).country ?? ''); };
  const t0 = performance.now();
  const fighting = () => sides.some((a) => sides.some((b) => a < b && atWar(session.state, a, b)));
  // From the first day of the war (which may be a few days off in a saved world) to its last.
  let h = 0, begun = false;
  for (; h < days * HOURS_PER_DAY; h++) {
    session.advance(1);
    const war = fighting();
    if (begun && !war) break;
    begun ||= war;
    if (war) watch.hour();
  }
  const msPerDay = ((performance.now() - t0) * HOURS_PER_DAY) / h;
  setDiary(null);
  session.onCommand = undefined;
  return { figures: watch.figures(), rounds, msPerDay };
}

export function describe(f: WarFigures): string {
  const pc = (x: number) => `${Math.round(x * 100)}%`;
  return [
    `${f.days} days of war, formations ${f.formations}, marching ${pc(f.marching)}, attacking ${pc(f.attacking)}, in battle ${pc(f.inBattle)}`,
    `at the front ${pc(f.atFront)}, within 3 ${pc(f.nearFront)}, fed ${pc(f.fed)}, hungry ${pc(f.hungry)}`,
    `redraws ${f.redraws.toFixed(1)} a month and army, sector churn ${f.sectorChurn.toFixed(0)}, of it jumps ${f.jumped.toFixed(0)}, armies with no stretch of their own ${pc(f.whole)}`,
    `battles ${f.battles}, median ${f.battleHours.median} h, mean ${f.battleHours.mean}, 9 in 10 under ${f.battleHours.p90}, won ${pc(f.won)}`,
    `lost ${JSON.stringify(f.lost)}, ground ${JSON.stringify(f.taken)}`,
  ].join('\n  ');
}

/** The state after a game, for checks. */
export type { GameState };
