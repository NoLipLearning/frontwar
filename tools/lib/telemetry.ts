// Per-game telemetry for the tuning sweep: the "why" behind one computer-only game, in the spirit
// of an observer run with event logging. It watches a GameSession day by day and keeps
//   1. vitals: each watched country's health every few weeks (army, equipment, industry, supply, politics),
//   2. events: wars, peace, surrenders, capitals falling, civil wars, and the land battles,
//   3. decisions: the computer's orders counted (and a sample of refused ones), its posture and rival,
//      and a weekly snapshot of every army,
//   4. alarms: problems a designer would want to know about, each with its first day and how long it lasted,
// and boils it all down to a few outcome numbers for the sweep's statistics and a short Markdown digest.
//
// Read only: it reads the state and watches commands through `session.onCommand` (chaining any handler
// already there) and never changes the game. Tools may use floats; the simulation never sees them.
import {
  HOURS_PER_DAY,
  MILLI,
  atWar,
  checkInvariants,
  currentBattles,
  dateFromHour,
  formationRule,
  setLedger,
  sortedIds,
  stabilityOf,
  supplyOf,
  supplyTable,
  warSupportOf,
  type Command,
  type FormationRule,
  type GameSession,
  type GameState,
  type LandData,
  type Ledger,
} from '../../src/sim';
import { counting } from '../../src/sim/ledger';
import type { OutcomeInfo } from './sweep-types';

// ---- Thresholds (what counts as a problem) ---------------------------------------------------

/** An army is idle on a day when none of its formations marched or fought; this many idle days in a row while at war rings the alarm. */
export const IDLE_ARMY_DAYS = 60;
/** A production line is starved when it has less than this share of its raw materials (thousandths)... */
export const STARVED_LINE_MILLI = 700;
/** ...for this many days in a row. */
export const STARVED_LINE_DAYS = 90;
/** Store glut: the stockpile of an equipment grew at this many vitals samples in a row while formations in the field lacked it. */
export const GLUT_SAMPLES = 3;
/** Manpower counts as run out below this many men. */
export const MANPOWER_ZERO = 1000;
/** Days in a row with manpower run out while at war before the alarm rings. */
export const MANPOWER_ZERO_DAYS = 14;
/** A formation is out of supply below this (thousandths)... */
export const OUT_OF_SUPPLY_MILLI = 500;
/** ...and a country is short of supply when at least this share of its formations is (thousandths)... */
export const SUPPLY_SHORT_SHARE_MILLI = 250;
/** ...for this many days in a row. */
export const SUPPLY_SHORT_DAYS = 30;
/** Supply is worked out only every this many days (it is the costliest thing telemetry does). */
export const SUPPLY_EVERY_DAYS = 5;
/** Sanity checks (src/sim/invariants.ts) every this many days. */
export const INVARIANTS_EVERY_DAYS = 30;
/** Army snapshots every this many days. */
export const ARMY_EVERY_DAYS = 7;

// ---- Caps (so one game's story stays small) ----------------------------------------------------

export const STORY_CAP_BYTES = 300_000;
/** Events kept per game: those of the watched great powers and, apart, everyone else's (small countries joining and leaving wars filled the log by 1942 in ten-year games). */
const EVENT_CAP = 300;
const MINOR_EVENT_CAP = 100;
const BIG_BATTLES = 30;
const PAIR_CAP = 120;
const REFUSED_SAMPLE_CAP = 40;
const REFUSED_PER_TYPE = 4;
const REFUSED_JSON_CHARS = 300;
const VITALS_ROWS_PER_COUNTRY = 90;
const ARMY_ROWS_CAP = 1500;
const ALARM_CAP = 150;
const INVARIANT_KINDS_CAP = 30;
const KEY_EQUIPMENT = 4;

// ---- The story ----------------------------------------------------------------------------------

export interface VitalsRow {
  date: string;
  /** Men who can be called up now. */
  manpower: number;
  formations: number;
  training: number;
  /** Average strength and organisation of formations on the map, in thousandths. */
  strength: number;
  organisation: number;
  /** Equipment held by formations against what they hold at full strength, in thousandths (null with no formations). */
  equipFill: number | null;
  /** Equipment missing from formations in the field, all kinds summed. */
  equipShort: number;
  /** All finished equipment in store. */
  store: number;
  /** Key equipment (the kinds its formations need most): [in store, missing from the field]. */
  key: Record<string, [number, number]>;
  workshops: number;
  arsenals: number;
  /** Arsenals assigned to production lines. */
  arsenalsWorking: number;
  /** Arsenal output while raw materials run short, in thousandths (1000 = full). */
  industry: number;
  /** Production lines with less than STARVED_LINE_MILLI of their materials. */
  linesStarved: number;
  /** Raw materials that are short today: resource to tonnes in store (only those at zero). */
  rawEmpty: string[];
  /** Share of formations below OUT_OF_SUPPLY_MILLI supply, in thousandths (last measured). */
  supplyShort: number;
  statesOwned: number;
  /** Foreign states held in full. */
  statesHeld: number;
  /** In thousandths; null without political rules. */
  stability: number | null;
  warSupport: number | null;
  enemies: number;
  /** Aircraft fit to fly in all wings, warships in all fleets, and free merchant convoys. */
  planes: number;
  warships: number;
  convoys: number;
  posture: string;
  rival: string;
}

export type StoryEventKind =
  | 'war.declared' | 'war.joined' | 'war.left' | 'war.ended'
  | 'surrender' | 'peace' | 'capital.fell' | 'capital.retaken'
  | 'landless' | 'civilwar' | 'posture' | 'outcome';

export interface StoryEvent {
  date: string;
  kind: StoryEventKind;
  /** Countries involved, the first being the one it happened to or the one that did it. */
  who: string[];
  text: string;
}

export interface BattleStory {
  province: number;
  terrain: string;
  attacker: string;
  defender: string;
  start: string;
  days: number;
  /** Most formations seen on each side. */
  attackers: number;
  defenders: number;
  /** Sum of formation strength (1.0 = one full formation) on each side when first seen and when last seen. */
  attackStrength: [number, number];
  defendStrength: [number, number];
  /** 'attacker' if the attacker held the province at the end, else 'defender'. */
  winner: 'attacker' | 'defender';
}

export interface ArmySnapshot {
  date: string;
  army: string;
  owner: string;
  plan: string;
  enemy: string;
  formations: number;
  executing: boolean;
  /** Days in the past week some formation of it fought, and some marched. */
  foughtDays: number;
  movedDays: number;
  /** Idle days in a row so far while at war. */
  idleRun: number;
}

export interface StoryAlarm {
  code: 'army.idle' | 'production.starved' | 'store.glut' | 'manpower.zero' | 'supply.short' | `invariant.${string}`;
  country: string;
  detail: string;
  first: string;
  /** Days it lasted (up to the end of the game when still going); 0 for invariants. */
  days: number;
  ongoing: boolean;
}

/** What one watched country lost in the air and at sea (counted from the simulation's ledger). */
export interface SeaAirStory {
  planesLost: number;
  shipsSunk: number;
  convoysSunk: number;
  minesLaid: number;
  minesSwept: number;
  /** Warships sunk by class and by cause (battle, air, port, mines); only kinds that happened. */
  sunkByClass: Record<string, number>;
  sunkByCause: Record<string, number>;
}

export interface GameStory {
  countries: string[];
  start: string;
  end: string;
  days: number;
  vitalsEveryDays: number;
  vitals: Record<string, VitalsRow[]>;
  events: StoryEvent[];
  eventsDropped: number;
  battles: {
    count: number;
    biggest: BattleStory[];
    /** "ATTACKER>DEFENDER" to [battles, won by the attacker]. */
    pairs: Record<string, [number, number]>;
    /** Battles won (as attacker or defender) and lost, by watched country. */
    won: Record<string, number>;
    lost: Record<string, number>;
  };
  decisions: {
    /** country to command type to [accepted, refused]. Only watched countries. */
    orders: Record<string, Record<string, [number, number]>>;
    refusedSample: { date: string; country: string; json: string; reason?: string }[];
    /** "country type" to refusal reason (numbers blanked) to count: why the rules said no. */
    refusedWhy: Record<string, Record<string, number>>;
    /** Posture and rival per vitals sample: country to "date posture rival" lines, only when they change. */
    postures: Record<string, string[]>;
    armies: ArmySnapshot[];
    armyEveryDays: number;
    note: string;
  };
  alarms: StoryAlarm[];
  alarmsDropped: number;
  /** Air and sea losses per watched country. Empty when another tool already held the ledger. */
  seaAir: Record<string, SeaAirStory>;
}

// ---- Outcomes ----------------------------------------------------------------------------------

const PER_COUNTRY: Record<string, OutcomeInfo> = {
  formations: { label: 'formations on the map at the end', unit: 'formations' },
  manpowerEnd: { label: 'manpower left at the end', unit: 'men', note: 'null if the country is gone' },
  statesEnd: { label: 'states owned plus foreign states held in full at the end', unit: 'states' },
  idleArmyDays: { label: 'army-days idle while at war (no formation of the army marched or fought)', unit: 'army-days', note: 'lower is usually better' },
  supplyShortDays: { label: `days with ${SUPPLY_SHORT_SHARE_MILLI / 10}%+ of formations below ${OUT_OF_SUPPLY_MILLI / 10}% supply`, unit: 'days', note: 'lower is better' },
  planesLost: { label: 'aircraft lost (shot down, worn out or destroyed on the ground)', unit: 'planes' },
  shipsSunk: { label: 'warships sunk (battle, air strikes, port strikes, mines)', unit: 'ships' },
  convoysSunk: { label: 'merchant convoys sunk', unit: 'convoys' },
  planesEnd: { label: 'aircraft fit to fly at the end', unit: 'planes' },
  warshipsEnd: { label: 'warships afloat at the end', unit: 'ships' },
  battlesWon: { label: 'land battles won (attacking and taking, or defending and holding)', unit: 'battles' },
};

const GLOBAL: Record<string, OutcomeInfo> = {
  'alarms.count': { label: 'design alarms raised (idle armies, starved lines, gluts, manpower, supply)', unit: 'alarms', note: 'lower is better' },
  'invariants.count': { label: 'kinds of sanity alarm (src/sim/invariants.ts) seen', unit: 'kinds', note: 'should be 0' },
  'battles.count': { label: 'land battles fought (seen once a day)', unit: 'battles' },
  'wars.count': { label: 'wars declared during the game', unit: 'wars' },
  'capitals.fallen': { label: 'capitals taken by an enemy', unit: 'capitals' },
  'refused.share': { label: "share of the watched countries' computer orders the game refused", unit: '%', note: 'lower is better' },
  'starved.lineDays': { label: 'production line-days starved of raw materials (watched countries)', unit: 'line-days', note: 'lower is better' },
  'glut.count': { label: 'store gluts: equipment piling up while formations lack it', unit: 'alarms', note: 'should be 0' },
};

/** Plain-language label and unit for a telemetry outcome name ("DEU.formations", "alarms.count"...). */
export function describeTelemetryOutcome(name: string): OutcomeInfo {
  if (GLOBAL[name]) return GLOBAL[name]!;
  const dot = name.indexOf('.');
  const info = dot > 0 ? PER_COUNTRY[name.slice(dot + 1)] : undefined;
  if (info) return { ...info, label: `${name.slice(0, dot)}: ${info.label}` };
  return { label: name, unit: '' };
}

/** Every outcome name telemetry gives for these countries, with what each means. */
export function telemetryOutcomes(countries: string[]): Record<string, OutcomeInfo> {
  const out: Record<string, OutcomeInfo> = {};
  for (const c of countries) for (const k of Object.keys(PER_COUNTRY)) out[`${c}.${k}`] = describeTelemetryOutcome(`${c}.${k}`);
  for (const k of Object.keys(GLOBAL)) out[k] = GLOBAL[k]!;
  return out;
}

/** The outcomes for the usual eight great powers. */
export const TELEMETRY_OUTCOMES: Record<string, OutcomeInfo> = telemetryOutcomes(['DEU', 'FRA', 'GBR', 'ITA', 'JPN', 'POL', 'SUN', 'USA']);

// ---- The watcher -------------------------------------------------------------------------------

export interface TelemetryOptions {
  /** The great powers to watch, e.g. DEU FRA SUN GBR POL ITA JPN USA. */
  countries: string[];
  /** Days between vitals rows (default 30). */
  vitalsEveryDays?: number;
}

const dayText = (hour: number) => {
  const d = dateFromHour(hour);
  return `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`;
};
const dayOf = (hour: number) => Math.floor(hour / HOURS_PER_DAY);

interface OpenBattle {
  province: number;
  attacker: string;
  defender: string;
  startHour: number;
  lastHour: number;
  attackers: number;
  defenders: number;
  aFirst: number;
  dFirst: number;
  aLast: number;
  dLast: number;
}

interface Run {
  /** First day of the run, and days so far. */
  since: number;
  days: number;
  /** Index into alarms once the alarm has rung. */
  alarm?: number;
  detail?: string;
}

export class Telemetry {
  private readonly watch: string[];
  private readonly watchSet: Set<string>;
  private readonly every: number;
  private readonly startHour: number;
  private days = 0;
  private story: GameStory;
  private prevHandler: GameSession['onCommand'];
  private handler: NonNullable<GameSession['onCommand']>;
  // wars
  private conflicts = new Map<number, Set<string>>();
  private warsDeclared = 0;
  private peaceSeen: number;
  private conferencesSeen = new Set<string>();
  private capitalLost = new Set<string>();
  private capitalsFallen = 0;
  private landless = new Set<string>();
  private civilSeen = new Set<string>();
  private outcomeSeen = false;
  // air and sea, counted from the simulation's ledger
  private ledger: Ledger | null = null;
  private seaAir: Record<string, SeaAirStory> = {};
  // battles
  private openBattles = new Map<string, OpenBattle>();
  private allBattles = 0;
  // armies
  private armyFought = new Map<string, number>();
  private armyMoved = new Map<string, number>();
  private armyIdle = new Map<string, Run>();
  private idleArmyDays: Record<string, number> = {};
  // production, manpower, supply, stores
  private starved = new Map<string, Run>();
  private starvedLineDays = 0;
  private manpowerRun = new Map<string, Run>();
  private supplyRun = new Map<string, Run>();
  private supplyShortDays: Record<string, number> = {};
  private supplyShare: Record<string, number> = {};
  private lastStore = new Map<string, number>();
  private glutRun = new Map<string, Run>();
  private gluts = 0;
  private invariantKinds = new Set<string>();
  private lastPosture: Record<string, string> = {};
  // orders
  private ordersOk = 0;
  private ordersRefused = 0;

  constructor(readonly session: GameSession, readonly land: LandData, opts: TelemetryOptions) {
    this.watch = [...opts.countries].sort();
    this.watchSet = new Set(this.watch);
    this.every = Math.max(1, opts.vitalsEveryDays ?? 30);
    const state = session.state;
    this.startHour = state.hour;
    this.story = {
      countries: this.watch,
      start: dayText(state.hour),
      end: dayText(state.hour),
      days: 0,
      vitalsEveryDays: this.every,
      vitals: Object.fromEntries(this.watch.map((c) => [c, []])),
      events: [],
      eventsDropped: 0,
      battles: { count: 0, biggest: [], pairs: {}, won: {}, lost: {} },
      decisions: {
        orders: {},
        refusedSample: [],
        refusedWhy: {},
        postures: {},
        armies: [],
        armyEveryDays: ARMY_EVERY_DAYS,
        note: 'Refused orders are counted by type and by the reason the rules gave (numbers blanked); a sample keeps the command as JSON.',
      },
      alarms: [],
      alarmsDropped: 0,
      seaAir: {},
    };
    for (const c of state.conflicts) this.conflicts.set(c.id, new Set([...c.attackers, ...c.defenders]));
    this.peaceSeen = state.peaceLog.length > 0 ? state.peaceLog[state.peaceLog.length - 1]!.hour : -1;
    for (const conf of state.conferences) this.conferencesSeen.add(`${conf.loser}@${conf.openedHour}`);
    for (const cw of state.civilWars ?? []) this.civilSeen.add(`${cw.parent}>${cw.rebel}`);
    for (const id of sortedIds(state.countries)) if (this.capitalHolder(state, id)) this.capitalLost.add(id);
    this.outcomeSeen = state.outcome !== null;
    this.prevHandler = session.onCommand;
    this.handler = (command, ok, byComputer, reason) => {
      this.prevHandler?.(command, ok, byComputer, reason);
      this.onCommand(command, ok, reason);
    };
    session.onCommand = this.handler;
    this.installLedger();
    this.sample(true);
  }

  /** Stops watching commands, handing `onCommand` back to whatever was there before. */
  detach(): void {
    if (this.session.onCommand === this.handler) this.session.onCommand = this.prevHandler;
    // Hand the ledger back (there was none: it is only installed when nobody else is counting).
    if (this.ledger) {
      setLedger(null);
      this.ledger = null;
    }
  }

  /** Counts air and sea losses for watched countries. The simulation lets only one ledger be set and cannot hand back the old one, so if another tool is counting, this stays out of its way. */
  private installLedger(): void {
    if (counting()) return;
    for (const c of this.watch) this.seaAir[c] = { planesLost: 0, shipsSunk: 0, convoysSunk: 0, minesLaid: 0, minesSwept: 0, sunkByClass: {}, sunkByCause: {} };
    this.ledger = {
      add: (key, country, amount) => {
        const row = this.seaAir[country];
        if (!row) return;
        if (key === 'planes.lost') row.planesLost += amount;
        else if (key === 'convoys.sunk') row.convoysSunk += amount;
        else if (key === 'mines.laid') row.minesLaid += amount;
        else if (key === 'mines.swept') row.minesSwept += amount;
        else if (key.startsWith('ships.sunkBy.')) row.sunkByCause[key.slice(13)] = (row.sunkByCause[key.slice(13)] ?? 0) + amount;
        else if (key.startsWith('ships.sunk.')) {
          row.shipsSunk += amount;
          row.sunkByClass[key.slice(11)] = (row.sunkByClass[key.slice(11)] ?? 0) + amount;
        }
      },
    };
    setLedger(this.ledger);
  }

  /** Call after every game day. */
  day(): void {
    const state = this.session.state;
    this.days = Math.round((state.hour - this.startHour) / HOURS_PER_DAY);
    const today = dayOf(state.hour);
    this.wars(state);
    this.diplomacy(state);
    this.capitals(state);
    this.battles(state);
    this.armies(state, today);
    this.production(state, today);
    this.manpower(state, today);
    if (this.days % SUPPLY_EVERY_DAYS === 0) this.supply(state, today);
    if (this.days % ARMY_EVERY_DAYS === 0) this.snapshotArmies(state);
    if (this.days % INVARIANTS_EVERY_DAYS === 0) this.invariants(state);
    if (this.days % this.every === 0) this.sample(false);
  }

  finish(): { outcomes: Record<string, number | null>; story: GameStory } {
    const state = this.session.state;
    this.detach();
    // Battles still going: write them down as they stand.
    for (const b of [...this.openBattles.values()]) this.closeBattle(state, b);
    this.openBattles.clear();
    const story = this.story;
    story.end = dayText(state.hour);
    story.days = Math.round((state.hour - this.startHour) / HOURS_PER_DAY);
    story.battles.count = this.allBattles;
    story.seaAir = this.seaAir;
    story.battles.biggest.sort((a, b) => weight(b) - weight(a) || a.start.localeCompare(b.start) || a.province - b.province);
    story.alarms.sort((a, b) => a.first.localeCompare(b.first) || a.code.localeCompare(b.code) || a.country.localeCompare(b.country));
    this.shrink();

    const outcomes: Record<string, number | null> = {};
    const owned = new Map<string, number>();
    for (const id in state.states) owned.set(state.states[id]!.owner, (owned.get(state.states[id]!.owner) ?? 0) + 1);
    for (const id in state.occupation) {
      const o = state.occupation[id]!;
      if (!o.annexed && state.states[id]?.owner !== o.occupier) owned.set(o.occupier, (owned.get(o.occupier) ?? 0) + 1);
    }
    const formations = new Map<string, number>();
    for (const id in state.units) formations.set(state.units[id]!.owner, (formations.get(state.units[id]!.owner) ?? 0) + 1);
    const planes = airStrength(state);
    const warships = fleetStrength(state);
    for (const c of this.watch) {
      const country = state.countries[c];
      outcomes[`${c}.formations`] = formations.get(c) ?? 0;
      outcomes[`${c}.manpowerEnd`] = country && (owned.get(c) ?? 0) > 0 ? country.manpower : null;
      outcomes[`${c}.statesEnd`] = owned.get(c) ?? 0;
      outcomes[`${c}.idleArmyDays`] = this.idleArmyDays[c] ?? 0;
      outcomes[`${c}.supplyShortDays`] = this.supplyShortDays[c] ?? 0;
      outcomes[`${c}.battlesWon`] = story.battles.won[c] ?? 0;
      const sa = this.seaAir[c];
      outcomes[`${c}.planesLost`] = sa ? sa.planesLost : null;
      outcomes[`${c}.shipsSunk`] = sa ? sa.shipsSunk : null;
      outcomes[`${c}.convoysSunk`] = sa ? sa.convoysSunk : null;
      outcomes[`${c}.planesEnd`] = planes.get(c) ?? 0;
      outcomes[`${c}.warshipsEnd`] = warships.get(c) ?? 0;
    }
    outcomes['alarms.count'] = story.alarms.filter((a) => !a.code.startsWith('invariant.')).length + story.alarmsDropped;
    outcomes['invariants.count'] = this.invariantKinds.size;
    outcomes['battles.count'] = this.allBattles;
    outcomes['wars.count'] = this.warsDeclared;
    outcomes['capitals.fallen'] = this.capitalsFallen;
    const orders = this.ordersOk + this.ordersRefused;
    outcomes['refused.share'] = orders > 0 ? Math.round((1000 * this.ordersRefused) / orders) / 10 : null;
    outcomes['starved.lineDays'] = this.starvedLineDays;
    outcomes['glut.count'] = this.gluts;
    return { outcomes, story };
  }

  // ---- commands ----

  private onCommand(command: Command, ok: boolean, reason?: string): void {
    const country = (command as { country?: string }).country ?? '';
    if (!this.watchSet.has(country)) return;
    if (ok) this.ordersOk++;
    else this.ordersRefused++;
    const byType = (this.story.decisions.orders[country] ??= {});
    const n = (byType[command.type] ??= [0, 0]);
    n[ok ? 0 : 1]++;
    if (!ok) {
      const why = (this.story.decisions.refusedWhy[`${country} ${command.type}`] ??= {});
      const key = (reason ?? 'no reason given').replace(/-?\d[\d.,]*/g, '#').slice(0, 120);
      if (key in why || Object.keys(why).length < 8) why[key] = (why[key] ?? 0) + 1;
      const sample = this.story.decisions.refusedSample;
      if (sample.length < REFUSED_SAMPLE_CAP && n[1] <= REFUSED_PER_TYPE) {
        let json = JSON.stringify(command);
        if (json.length > REFUSED_JSON_CHARS) json = `${json.slice(0, REFUSED_JSON_CHARS)}…`;
        sample.push({ date: dayText(this.session.state.hour), country, json, reason });
      }
    }
  }

  // ---- events ----

  private majorEvents = 0;
  private minorEvents = 0;
  private event(kind: StoryEventKind, who: string[], text: string): void {
    // Joining or leaving a war is the joiner's event; anything else belongs to everyone it names.
    const major = kind === 'war.joined' || kind === 'war.left' ? this.watchSet.has(who[0] ?? '') : who.length === 0 || who.some((c) => this.watchSet.has(c));
    if (major ? this.majorEvents >= EVENT_CAP : this.minorEvents >= MINOR_EVENT_CAP) {
      this.story.eventsDropped++;
      return;
    }
    if (major) this.majorEvents++; else this.minorEvents++;
    this.story.events.push({ date: dayText(this.session.state.hour), kind, who, text });
  }

  private wars(state: GameState): void {
    const seen = new Set<number>();
    for (const c of state.conflicts) {
      seen.add(c.id);
      const known = this.conflicts.get(c.id);
      const members = [...c.attackers, ...c.defenders];
      if (!known) {
        this.warsDeclared++;
        this.event('war.declared', [c.attackerLeader, c.defenderLeader], `${c.attackerLeader} declares war on ${c.defenderLeader}${c.why[c.attackerLeader] ? ` (${String(c.why[c.attackerLeader])})` : ''}; sides ${c.attackers.join(',')} v ${c.defenders.join(',')}`);
        this.conflicts.set(c.id, new Set(members));
        continue;
      }
      for (const m of members) {
        if (known.has(m)) continue;
        const side = c.attackers.includes(m) ? c.attackerLeader : c.defenderLeader;
        const other = side === c.attackerLeader ? c.defenderLeader : c.attackerLeader;
        this.event('war.joined', [m, other], `${m} joins ${side}'s war against ${other}${c.why[m] ? ` (${String(c.why[m])})` : ''}`);
        known.add(m);
      }
      for (const m of [...known]) {
        if (members.includes(m)) continue;
        this.event('war.left', [m], `${m} leaves the war of ${c.attackerLeader} v ${c.defenderLeader}`);
        known.delete(m);
      }
    }
    for (const [id, members] of [...this.conflicts]) {
      if (seen.has(id)) continue;
      this.event('war.ended', [...members].sort(), `war #${id} ends (${[...members].sort().join(', ')})`);
      this.conflicts.delete(id);
    }
  }

  private diplomacy(state: GameState): void {
    for (const conf of state.conferences) {
      const key = `${conf.loser}@${conf.openedHour}`;
      if (this.conferencesSeen.has(key)) continue;
      this.conferencesSeen.add(key);
      this.event('surrender', [conf.loser, ...conf.seats.map((s) => s.country)], `${conf.loser} surrenders; peace conference with ${conf.seats.map((s) => s.country).join(', ')}`);
    }
    for (const rec of state.peaceLog) {
      if (rec.hour <= this.peaceSeen) continue;
      const kinds: Record<string, number> = {};
      for (const r of rec.results) {
        const k = r.demand.kind === 'liberate' ? `liberate ${r.demand.country}` : r.demand.kind === 'take' ? 'take' : r.demand.kind;
        const label = `${r.country} ${k}`;
        kinds[label] = (kinds[label] ?? 0) + 1;
      }
      const parts = Object.keys(kinds).sort().map((k) => (kinds[k]! > 1 ? `${k} ×${kinds[k]}` : k));
      this.event('peace', [rec.loser, ...new Set(rec.results.map((r) => r.country))], `peace with ${rec.loser}: ${parts.join('; ') || 'nothing taken'}`);
    }
    if (state.peaceLog.length > 0) this.peaceSeen = Math.max(this.peaceSeen, state.peaceLog[state.peaceLog.length - 1]!.hour);
    for (const cw of state.civilWars ?? []) {
      const key = `${cw.parent}>${cw.rebel}`;
      if (this.civilSeen.has(key)) continue;
      this.civilSeen.add(key);
      this.event('civilwar', [cw.parent, cw.rebel], `civil war in ${cw.parent}: ${cw.rebel} rises (${cw.ideology})`);
    }
    if (!this.outcomeSeen && state.outcome) {
      this.outcomeSeen = true;
      this.event('outcome', [], `the game is decided: ${JSON.stringify(state.outcome).slice(0, 200)}`);
    }
  }

  private capitalHolder(state: GameState, id: string): string | undefined {
    const cap = state.countries[id]?.capital ?? 0;
    if (cap <= 0) return undefined;
    const holder = state.control[cap];
    return holder !== undefined && holder !== id && atWar(state, id, holder) ? holder : undefined;
  }

  private capitals(state: GameState): void {
    for (const id of sortedIds(state.countries)) {
      const holder = this.capitalHolder(state, id);
      if (holder && !this.capitalLost.has(id)) {
        this.capitalLost.add(id);
        this.capitalsFallen++;
        this.event('capital.fell', [id, holder], `${id}'s capital falls to ${holder}`);
      } else if (!holder && this.capitalLost.has(id)) {
        this.capitalLost.delete(id);
        // Only news when the country itself holds it again (not when a peace simply ended the war).
        const cap = state.countries[id]?.capital ?? 0;
        const now = cap > 0 ? (state.control[cap] ?? state.states[this.land.state[cap] ?? '']?.owner) : undefined;
        if (now === id) this.event('capital.retaken', [id], `${id} holds its capital again`);
      }
    }
  }

  // ---- battles ----

  private battles(state: GameState): void {
    if (state.wars.length === 0 && this.openBattles.size === 0) return;
    const still = new Set<string>();
    for (const battle of currentBattles(state, this.land)) {
      const a = [...battle.attackers.engaged, ...battle.attackers.reserve];
      const d = [...battle.defenders.engaged, ...battle.defenders.reserve];
      const first = state.units[a[0] ?? ''];
      const other = state.units[d[0] ?? ''];
      if (!first || !other) continue;
      const key = `${battle.province}|${first.owner}`;
      still.add(key);
      const aStr = strengthOf(state, a);
      const dStr = strengthOf(state, d);
      const known = this.openBattles.get(key);
      if (known) {
        known.attackers = Math.max(known.attackers, a.length);
        known.defenders = Math.max(known.defenders, d.length);
        known.aLast = aStr;
        known.dLast = dStr;
        known.lastHour = state.hour;
      } else {
        this.openBattles.set(key, {
          province: battle.province, attacker: first.owner, defender: other.owner, startHour: state.hour, lastHour: state.hour,
          attackers: a.length, defenders: d.length, aFirst: aStr, dFirst: dStr, aLast: aStr, dLast: dStr,
        });
      }
    }
    for (const [key, b] of [...this.openBattles]) {
      if (still.has(key)) continue;
      this.openBattles.delete(key);
      this.closeBattle(state, b);
    }
  }

  private closeBattle(state: GameState, b: OpenBattle): void {
    this.allBattles++;
    const holder = state.control[b.province] ?? state.states[this.land.state[b.province] ?? '']?.owner ?? '';
    const winner: 'attacker' | 'defender' = holder === b.attacker ? 'attacker' : 'defender';
    const pairs = this.story.battles.pairs;
    const pk = `${b.attacker}>${b.defender}`;
    if (pairs[pk] || Object.keys(pairs).length < PAIR_CAP) {
      const p = (pairs[pk] ??= [0, 0]);
      p[0]++;
      if (winner === 'attacker') p[1]++;
    }
    const w = winner === 'attacker' ? b.attacker : b.defender;
    const l = winner === 'attacker' ? b.defender : b.attacker;
    if (this.watchSet.has(w)) this.story.battles.won[w] = (this.story.battles.won[w] ?? 0) + 1;
    if (this.watchSet.has(l)) this.story.battles.lost[l] = (this.story.battles.lost[l] ?? 0) + 1;
    const story: BattleStory = {
      province: b.province,
      terrain: String(this.land.terrain[b.province] ?? ''),
      attacker: b.attacker,
      defender: b.defender,
      start: dayText(b.startHour),
      days: Math.max(1, Math.round((b.lastHour - b.startHour) / HOURS_PER_DAY) + 1),
      attackers: b.attackers,
      defenders: b.defenders,
      attackStrength: [round2(b.aFirst), round2(b.aLast)],
      defendStrength: [round2(b.dFirst), round2(b.dLast)],
      winner,
    };
    const big = this.story.battles.biggest;
    if (big.length < BIG_BATTLES) big.push(story);
    else {
      let min = 0;
      for (let i = 1; i < big.length; i++) if (weight(big[i]!) < weight(big[min]!)) min = i;
      if (weight(story) > weight(big[min]!)) big[min] = story;
    }
  }

  // ---- armies ----

  private armies(state: GameState, today: number): void {
    const marching = state.marching.length > 0 ? new Set(state.marching) : null;
    const since = state.hour - HOURS_PER_DAY;
    for (const id of sortedIds(state.armies)) {
      const army = state.armies[id]!;
      if (!this.watchSet.has(army.owner) || army.units.length === 0) {
        this.endRun(this.armyIdle, id, today);
        continue;
      }
      let fought = false;
      let moved = false;
      for (const u of army.units) {
        const unit = state.units[u];
        if (!unit) continue;
        if (unit.lastCombatHour >= since) fought = true;
        if (marching?.has(u)) moved = true;
        if (fought && moved) break;
      }
      if (fought) this.armyFought.set(id, (this.armyFought.get(id) ?? 0) + 1);
      if (moved) this.armyMoved.set(id, (this.armyMoved.get(id) ?? 0) + 1);
      const atWarNow = state.wars.some((w) => w.startsWith(`${army.owner}|`) || w.endsWith(`|${army.owner}`));
      if (atWarNow && !fought && !moved) {
        this.idleArmyDays[army.owner] = (this.idleArmyDays[army.owner] ?? 0) + 1;
        const detail = `army ${id} (${army.plan}${army.enemy ? ` v ${army.enemy}` : ''}, ${army.units.length} formations) neither marched nor fought`;
        this.extendRun(this.armyIdle, id, today, 'army.idle', army.owner, detail, IDLE_ARMY_DAYS);
      } else this.endRun(this.armyIdle, id, today);
    }
    for (const id of [...this.armyIdle.keys()]) if (!state.armies[id]) this.endRun(this.armyIdle, id, today);
  }

  private snapshotArmies(state: GameState): void {
    const rows = this.story.decisions.armies;
    const date = dayText(state.hour);
    for (const id of sortedIds(state.armies)) {
      const army = state.armies[id]!;
      if (!this.watchSet.has(army.owner)) continue;
      rows.push({
        date, army: id, owner: army.owner, plan: army.plan, enemy: army.enemy, formations: army.units.length, executing: army.executing,
        foughtDays: this.armyFought.get(id) ?? 0, movedDays: this.armyMoved.get(id) ?? 0, idleRun: this.armyIdle.get(id)?.days ?? 0,
      });
    }
    this.armyFought.clear();
    this.armyMoved.clear();
    if (rows.length > ARMY_ROWS_CAP) {
      // Thin: keep every other snapshot date, and take them half as often from now on.
      const dates = [...new Set(rows.map((r) => r.date))];
      const keep = new Set(dates.filter((_, i) => i % 2 === 1 || i === dates.length - 1));
      this.story.decisions.armies = rows.filter((r) => keep.has(r.date));
      this.story.decisions.armyEveryDays *= 2;
    }
  }

  // ---- production, manpower, supply ----

  private production(state: GameState, today: number): void {
    for (const c of this.watch) {
      const country = state.countries[c];
      const lines = country?.production ?? [];
      const starvedNow = new Set<string>();
      for (const line of lines) {
        if (line.arsenals <= 0 || (line.materialMilli ?? MILLI) >= STARVED_LINE_MILLI) continue;
        const key = `${c}|${line.equipment}`;
        if (starvedNow.has(key)) continue;
        starvedNow.add(key);
        this.starvedLineDays++;
        this.extendRun(this.starved, key, today, 'production.starved', c, `line making ${line.equipment} had ${Math.round((line.materialMilli ?? 0) / 10)}% of its raw materials`, STARVED_LINE_DAYS);
      }
      for (const key of [...this.starved.keys()]) if (key.startsWith(`${c}|`) && !starvedNow.has(key)) this.endRun(this.starved, key, today);
    }
  }

  private manpower(state: GameState, today: number): void {
    for (const c of this.watch) {
      const country = state.countries[c];
      const atWarNow = state.wars.some((w) => w.startsWith(`${c}|`) || w.endsWith(`|${c}`));
      if (country && atWarNow && country.manpower < MANPOWER_ZERO) this.extendRun(this.manpowerRun, c, today, 'manpower.zero', c, `manpower under ${MANPOWER_ZERO} men while at war`, MANPOWER_ZERO_DAYS);
      else this.endRun(this.manpowerRun, c, today);
    }
  }

  private supply(state: GameState, today: number): void {
    const any = this.watch.some((c) => state.countries[c]);
    if (!any) return;
    const table = supplyTable(state, this.land, this.watchSet);
    const n: Record<string, number> = {};
    const short: Record<string, number> = {};
    for (const id in state.units) {
      const u = state.units[id]!;
      if (!this.watchSet.has(u.owner)) continue;
      n[u.owner] = (n[u.owner] ?? 0) + 1;
      if (supplyOf(table, this.land, u) < OUT_OF_SUPPLY_MILLI) short[u.owner] = (short[u.owner] ?? 0) + 1;
    }
    for (const c of this.watch) {
      const share = n[c] ? Math.round((MILLI * (short[c] ?? 0)) / n[c]!) : 0;
      this.supplyShare[c] = share;
      if (share >= SUPPLY_SHORT_SHARE_MILLI) {
        this.supplyShortDays[c] = (this.supplyShortDays[c] ?? 0) + SUPPLY_EVERY_DAYS;
        this.extendRun(this.supplyRun, c, today, 'supply.short', c, `${Math.round(share / 10)}% of ${n[c]} formations under ${OUT_OF_SUPPLY_MILLI / 10}% supply`, SUPPLY_SHORT_DAYS, SUPPLY_EVERY_DAYS);
      } else this.endRun(this.supplyRun, c, today);
    }
  }

  private invariants(state: GameState): void {
    for (const a of checkInvariants(state, this.session.rules, this.land)) {
      const kind = `${a.code}|${a.detail.replace(/-?\d[\d.,]*/g, '#')}`;
      if (this.invariantKinds.has(kind)) continue;
      this.invariantKinds.add(kind);
      if (this.invariantKinds.size > INVARIANT_KINDS_CAP) continue;
      const named = this.watch.find((c) => new RegExp(`\\b${c}\\b`).test(a.detail)) ?? '';
      this.pushAlarm({ code: `invariant.${a.code}`, country: named, detail: a.detail.slice(0, 200), first: dayText(state.hour), days: 0, ongoing: false });
    }
  }

  // ---- vitals ----

  private sample(first: boolean): void {
    const state = this.session.state;
    const date = dayText(state.hour);
    const today = dayOf(state.hour);
    const owned: Record<string, { states: number; workshops: number; arsenals: number }> = {};
    for (const id in state.states) {
      const s = state.states[id]!;
      if (!this.watchSet.has(s.owner)) continue;
      const o = (owned[s.owner] ??= { states: 0, workshops: 0, arsenals: 0 });
      o.states++;
      o.workshops += s.workshops;
      o.arsenals += s.arsenals;
    }
    const held: Record<string, number> = {};
    for (const id in state.occupation) {
      const o = state.occupation[id]!;
      if (this.watchSet.has(o.occupier) && !o.annexed && state.states[id]?.owner !== o.occupier) held[o.occupier] = (held[o.occupier] ?? 0) + 1;
    }
    // Formations: strength, organisation and equipment held against full strength.
    const rules = new Map<string, FormationRule | undefined>();
    const army: Record<string, { n: number; str: number; org: number; have: number; full: number; short: Record<string, number>; need: Record<string, number> }> = {};
    for (const id in state.units) {
      const u = state.units[id]!;
      if (!this.watchSet.has(u.owner)) continue;
      const a = (army[u.owner] ??= { n: 0, str: 0, org: 0, have: 0, full: 0, short: {}, need: {} });
      a.n++;
      a.str += u.strengthMilli;
      a.org += u.organisationMilli;
      let rule = rules.get(u.formation);
      if (!rules.has(u.formation)) rules.set(u.formation, (rule = formationRule(state, this.land, u.formation)));
      if (!rule) continue;
      for (const k in rule.equipment) {
        const full = rule.equipment[k]!;
        const have = (full * Math.min(MILLI, u.strengthMilli)) / MILLI;
        a.full += full;
        a.have += have;
        a.need[k] = (a.need[k] ?? 0) + full;
        a.short[k] = (a.short[k] ?? 0) + (full - have);
      }
    }
    const planesNow = airStrength(state);
    const shipsNow = fleetStrength(state);
    for (const c of this.watch) {
      const country = state.countries[c];
      if (!country) continue;
      const a = army[c];
      const o = owned[c] ?? { states: 0, workshops: 0, arsenals: 0 };
      const store = Object.values(country.stockpile).reduce((n, x) => n + x, 0);
      const keyKinds = a ? Object.keys(a.need).sort((x, y) => a.need[y]! - a.need[x]! || x.localeCompare(y)).slice(0, KEY_EQUIPMENT) : [];
      const key: Record<string, [number, number]> = {};
      for (const k of keyKinds) key[k] = [country.stockpile[k] ?? 0, Math.round(a!.short[k] ?? 0)];
      const plan = state.strategy?.[c];
      let stability: number | null = null;
      let warSupport: number | null = null;
      const pol = this.session.rules.politics;
      if (pol && state.politics[c]) {
        stability = stabilityOf(state, pol, c).totalMilli;
        warSupport = warSupportOf(state, pol, c).totalMilli;
      }
      const row: VitalsRow = {
        date,
        manpower: country.manpower,
        formations: a?.n ?? 0,
        training: country.training.length,
        strength: a ? Math.round(a.str / a.n) : 0,
        organisation: a ? Math.round(a.org / a.n) : 0,
        equipFill: a && a.full > 0 ? Math.round((MILLI * a.have) / a.full) : null,
        equipShort: a ? Math.round(Object.values(a.short).reduce((n, x) => n + x, 0)) : 0,
        store,
        key,
        workshops: o.workshops,
        arsenals: o.arsenals,
        arsenalsWorking: country.production.reduce((n, l) => n + l.arsenals, 0),
        industry: country.industryMilli ?? MILLI,
        linesStarved: country.production.filter((l) => l.arsenals > 0 && (l.materialMilli ?? MILLI) < STARVED_LINE_MILLI).length,
        rawEmpty: Object.keys(country.resourceStock).filter((r) => (country.resourceStock[r] ?? 0) <= 0).sort(),
        supplyShort: this.supplyShare[c] ?? 0,
        statesOwned: o.states,
        statesHeld: held[c] ?? 0,
        stability,
        warSupport,
        enemies: state.wars.filter((w) => w.startsWith(`${c}|`) || w.endsWith(`|${c}`)).length,
        planes: planesNow.get(c) ?? 0,
        warships: shipsNow.get(c) ?? 0,
        convoys: country.convoys,
        posture: plan?.posture ?? '',
        rival: plan?.rival ?? '',
      };
      const rows = this.story.vitals[c]!;
      rows.push(row);
      if (rows.length > VITALS_ROWS_PER_COUNTRY) {
        // Thin: drop every other row but the first and the newest.
        this.story.vitals[c] = rows.filter((_, i) => i === 0 || i === rows.length - 1 || i % 2 === 0);
      }
      // Posture changes as decisions and events.
      const pr = `${row.posture} ${row.rival}`.trim();
      if (pr !== (this.lastPosture[c] ?? '')) {
        (this.story.decisions.postures[c] ??= []).push(`${date} ${pr || '(none)'}`);
        if (!first && pr) this.event('posture', [c, ...(row.rival ? [row.rival] : [])], `${c} posture ${row.posture}${row.rival ? `, rival ${row.rival}` : ''}`);
        this.lastPosture[c] = pr;
      }
      if (row.statesOwned === 0 && !this.landless.has(c)) {
        this.landless.add(c);
        if (!first) this.event('landless', [c], `${c} holds no state of its own`);
      }
      // Store glut: a kind piling up in store while formations in the field lack it.
      if (a) {
        for (const k of Object.keys(country.stockpile).sort()) {
          const now = country.stockpile[k] ?? 0;
          const key2 = `${c}|${k}`;
          const before = this.lastStore.get(key2);
          this.lastStore.set(key2, now);
          const lacking = (a.short[k] ?? 0) >= 1;
          if (before !== undefined && now > before && lacking) {
            const run = this.glutRun.get(key2) ?? { since: today, days: 0 };
            run.days++;
            this.glutRun.set(key2, run);
            const detail = `${k}: ${now} in store and rising while formations lack ${Math.round(a.short[k]!)}`;
            if (run.days >= GLUT_SAMPLES && run.alarm === undefined) {
              this.gluts++;
              run.alarm = this.pushAlarm({ code: 'store.glut', country: c, detail, first: dayText(run.since * HOURS_PER_DAY), days: (today - run.since), ongoing: true });
            } else if (run.alarm !== undefined) {
              const al = this.story.alarms[run.alarm];
              if (al) { al.days = today - run.since; al.detail = detail; }
            }
          } else if (this.glutRun.has(key2)) {
            const run = this.glutRun.get(key2)!;
            if (run.alarm !== undefined) {
              const al = this.story.alarms[run.alarm];
              if (al) al.ongoing = false;
            }
            this.glutRun.delete(key2);
          }
        }
      }
    }
  }

  // ---- alarm runs ----

  private pushAlarm(a: StoryAlarm): number | undefined {
    if (this.story.alarms.length >= ALARM_CAP) {
      this.story.alarmsDropped++;
      return undefined;
    }
    this.story.alarms.push(a);
    return this.story.alarms.length - 1;
  }

  private extendRun(runs: Map<string, Run>, key: string, today: number, code: StoryAlarm['code'], country: string, detail: string, threshold: number, step = 1): void {
    let run = runs.get(key);
    if (!run) runs.set(key, (run = { since: today, days: 0 }));
    run.days += step;
    run.detail = detail;
    if (run.days >= threshold && run.alarm === undefined) {
      run.alarm = this.pushAlarm({ code, country, detail, first: dayText(run.since * HOURS_PER_DAY), days: run.days, ongoing: true }) ?? -1;
    } else if (run.alarm !== undefined && run.alarm >= 0) {
      const al = this.story.alarms[run.alarm]!;
      al.days = run.days;
      al.detail = detail;
    }
  }

  private endRun(runs: Map<string, Run>, key: string, _today: number): void {
    const run = runs.get(key);
    if (!run) return;
    if (run.alarm !== undefined && run.alarm >= 0) this.story.alarms[run.alarm]!.ongoing = false;
    runs.delete(key);
  }

  /** Keeps the story under the size cap, thinning the bulkiest parts first. */
  private shrink(): void {
    const size = () => JSON.stringify(this.story).length;
    let guard = 0;
    while (size() > STORY_CAP_BYTES && guard++ < 12) {
      const d = this.story.decisions;
      if (d.armies.length > 200) {
        const dates = [...new Set(d.armies.map((r) => r.date))];
        const keep = new Set(dates.filter((_, i) => i % 2 === 1 || i === dates.length - 1));
        d.armies = d.armies.filter((r) => keep.has(r.date));
        d.armyEveryDays *= 2;
        continue;
      }
      let thinned = false;
      for (const c of this.watch) {
        const rows = this.story.vitals[c]!;
        if (rows.length > 24) {
          this.story.vitals[c] = rows.filter((_, i) => i === 0 || i === rows.length - 1 || i % 2 === 0);
          thinned = true;
        }
      }
      if (thinned) continue;
      if (this.story.events.length > 100) {
        // Small countries' comings and goings go first, then the latest events.
        const keep = this.story.events.filter((e) => !((e.kind === 'war.joined' || e.kind === 'war.left') && !this.watchSet.has(e.who[0] ?? '')));
        const next = keep.length < this.story.events.length ? keep : this.story.events.slice(0, 100);
        this.story.eventsDropped += this.story.events.length - next.length;
        this.story.events = next;
        continue;
      }
      break;
    }
  }
}

/** Aircraft fit to fly, by owner. */
function airStrength(state: GameState): Map<string, number> {
  const out = new Map<string, number>();
  for (const id in state.wings) {
    const w = state.wings[id]!;
    out.set(w.owner, (out.get(w.owner) ?? 0) + w.planes);
  }
  return out;
}

/** Warships afloat, by owner. */
function fleetStrength(state: GameState): Map<string, number> {
  const out = new Map<string, number>();
  for (const id in state.fleets) {
    const f = state.fleets[id]!;
    let n = 0;
    for (const k in f.ships) n += f.ships[k]!;
    out.set(f.owner, (out.get(f.owner) ?? 0) + n);
  }
  return out;
}

function strengthOf(state: GameState, ids: string[]): number {
  let s = 0;
  for (const id of ids) s += state.units[id]?.strengthMilli ?? 0;
  return s / MILLI;
}

const round2 = (x: number) => Math.round(x * 100) / 100;
const weight = (b: BattleStory) => (b.attackers + b.defenders) * b.days;

// ---- The digest ---------------------------------------------------------------------------------

const pct = (milli: number | null | undefined) => (milli === null || milli === undefined ? '–' : `${Math.round(milli / 10)}%`);
const big = (n: number) => (Math.abs(n) >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : Math.abs(n) >= 1e4 ? `${Math.round(n / 1e3)}k` : String(Math.round(n)));

/** A short Markdown digest (at most about 60 lines) of one game, for reading by a person or by Claude. */
export function storyDigest(story: GameStory): string {
  const out: string[] = [];
  out.push(`## Game ${story.start} → ${story.end} (${story.days} days)`);
  out.push('');
  out.push(`Battles ${story.battles.count}; design alarms ${story.alarms.filter((a) => !a.code.startsWith('invariant.')).length}${story.alarmsDropped ? ` (+${story.alarmsDropped} dropped)` : ''}; events ${story.events.length}${story.eventsDropped ? ` (+${story.eventsDropped} dropped)` : ''}.`);
  out.push('');
  out.push('### Key events');
  // The headlines of the whole game: wars, surrenders, peaces and capitals that involve a watched great power.
  const watched = new Set(story.countries);
  const KEY = new Set(['war.declared', 'surrender', 'peace', 'capital.fell', 'capital.retaken', 'civilwar', 'outcome', 'landless']);
  const key = story.events.filter((e) => KEY.has(e.kind) && (e.who.length === 0 || e.who.some((c) => watched.has(c))));
  const shown = key.slice(0, 40);
  for (const e of shown) out.push(`- ${e.date} ${e.text}`);
  if (key.length > shown.length) out.push(`- … ${key.length - shown.length} more`);
  if (key.length === 0) out.push('- none');
  out.push('');
  out.push('### Worst alarms');
  const alarms = [...story.alarms].sort((a, b) => b.days - a.days || a.first.localeCompare(b.first)).slice(0, 10);
  for (const a of alarms) out.push(`- ${a.code} ${a.country} from ${a.first}${a.days ? `, ${a.days} days${a.ongoing ? ' (still going)' : ''}` : ''}: ${a.detail}`);
  if (alarms.length === 0) out.push('- none');
  out.push('');
  out.push('### Countries (start → end)');
  out.push('| | formations | manpower | strength | equip fill | store | arsenals | industry | supply short | states (+held) | stability | posture | battles W/L |');
  out.push('|---|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const c of story.countries) {
    const rows = story.vitals[c] ?? [];
    if (rows.length === 0) continue;
    const a = rows[0]!;
    const b = rows[rows.length - 1]!;
    const arrow = (x: string, y: string) => (x === y ? x : `${x}→${y}`);
    out.push(`| ${c} | ${arrow(String(a.formations), String(b.formations))} | ${arrow(big(a.manpower), big(b.manpower))} | ${arrow(pct(a.strength), pct(b.strength))} | ${arrow(pct(a.equipFill), pct(b.equipFill))} | ${arrow(big(a.store), big(b.store))} | ${arrow(String(a.arsenals), String(b.arsenals))} | ${arrow(pct(a.industry), pct(b.industry))} | ${pct(b.supplyShort)} | ${arrow(`${a.statesOwned}+${a.statesHeld}`, `${b.statesOwned}+${b.statesHeld}`)} | ${arrow(pct(a.stability), pct(b.stability))} | ${arrow(a.posture || '–', b.posture || '–')} | ${story.battles.won[c] ?? 0}/${story.battles.lost[c] ?? 0} |`);
  }
  out.push('');
  out.push('### Biggest battles');
  for (const b of story.battles.biggest.slice(0, 5)) out.push(`- ${b.start} ${b.attacker}→${b.defender} at ${b.province} (${b.terrain}), ${b.days}d, ${b.attackers} v ${b.defenders} formations, ${b.winner} won`);
  if (story.battles.biggest.length === 0) out.push('- none');
  out.push('');
  out.push('### Air and sea');
  const lost = story.countries.filter((c) => {
    const s = story.seaAir?.[c];
    return s && (s.planesLost > 0 || s.shipsSunk > 0 || s.convoysSunk > 0);
  });
  for (const c of lost) {
    const s = story.seaAir[c]!;
    const classes = Object.entries(s.sunkByClass).sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0])).map(([k, n]) => `${n} ${k}`).join(', ');
    const causes = Object.entries(s.sunkByCause).sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0])).map(([k, n]) => `${k} ${n}`).join(', ');
    const rows = story.vitals[c] ?? [];
    const end = rows[rows.length - 1];
    out.push(`- ${c}: ${s.planesLost} planes lost, ${s.shipsSunk} warships sunk${classes ? ` (${classes}; by ${causes})` : ''}, ${s.convoysSunk} convoys sunk${end ? `; ends with ${end.planes} planes, ${end.warships} warships` : ''}`);
  }
  if (lost.length === 0) out.push('- no losses in the air or at sea');
  out.push('');
  out.push('### Most refused orders');
  const refused: [string, number, number][] = [];
  for (const c of Object.keys(story.decisions.orders).sort()) for (const [t, [ok, no]] of Object.entries(story.decisions.orders[c]!)) if (no > 0) refused.push([`${c} ${t}`, no, ok]);
  refused.sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]));
  for (const [name, no, ok] of refused.slice(0, 6)) {
    const why = Object.entries(story.decisions.refusedWhy?.[name] ?? {}).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
    out.push(`- ${name}: ${no} refused, ${ok} accepted${why ? ` (mostly: "${why[0]}", ${why[1]}×)` : ''}`);
  }
  if (refused.length === 0) out.push('- none');
  return out.slice(0, 60).join('\n');
}
