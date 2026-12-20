// The "why" report: one computer-only war played with the computer's diary (src/sim/diary.ts) open,
// boiled down to what each side's armies tried to do day by day and why, and the first link in the
// chain from "armies exist" to "the objective falls" that broke.
//
// The diary is told a reason at every decision; this file keeps them as spans (the same reason on
// days in a row is one line) and words them for a person. Read only: the game plays out exactly as
// it would without the diary (tests/diary.test.ts checks this).
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PEACE_RULES, RULES } from '../../src/game/setup';
import { surrenderTable } from '../../src/sim/peace';
import { warSupportOf } from '../../src/sim/politics';
import { supplyTable } from '../../src/sim/land';
import { bestCut, type Cut } from '../../src/sim/pockets';
import {
  DIARY_CODES,
  GameSession,
  HOURS_PER_DAY,
  atWar,
  dateFromHour,
  dayFromText,
  loadGame,
  holdersOf,
  setDiary,
  sortedIds,
  type Diary,
  type DiaryData,
  type GameState,
} from '../../src/sim';
import { applySets, savedWorld, WARS, type QuickWar } from './quick';
import { computerGame, type World } from './world';

const dateOf = (hour: number) => {
  const d = dateFromHour(hour);
  return `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`;
};

/** One reason held over days in a row. */
export interface Span {
  country: string;
  subject: string;
  code: string;
  from: number;
  to: number;
  days: number;
  /** Figures on the first and the last day. */
  first: DiaryData;
  last: DiaryData;
}

/** Per army and day, what its formations did when ordered to attack (summed over the day's rounds). */
interface ExecDay { units: number; attacked: number; fighting: number; refused: number; crowded: number; moving: number; notReady: number; behind: number; noWay: number; rounds: number }

const OFFENSIVE = (code: string) => code.startsWith('off.');

/** Collects the diary as spans. Notes the tool does not care about (other countries) are dropped. */
export class DiaryKeeper {
  spans: Span[] = [];
  private open = new Map<string, Span>();
  /** army -> day -> what its formations did. */
  exec = new Map<string, Map<number, ExecDay>>();
  /** country -> cause -> formation-days held back. */
  refill = new Map<string, Map<string, number>>();
  refillDays = new Map<string, number>();
  /** army -> times its front was redrawn, by reason. */
  redraws = new Map<string, Map<string, number>>();
  /** country -> its formations broken in battle: fell back, or cut off and surrendered. */
  broken = new Map<string, { fellBack: number; cutOff: number; routed: number; overrun: number; again1: number; again3: number; again7: number; units: Set<string> }>();
  private lastBreak = new Map<string, number>();
  /** subject (an army, a formation) -> the country whose note named it. */
  owner = new Map<string, string>();
  constructor(private watched: ReadonlySet<string>) {}

  note(hour: number, country: string, subject: string, code: string, data: DiaryData): void {
    if (!this.watched.has(country)) return;
    this.owner.set(subject, country);
    const day = Math.floor(hour / HOURS_PER_DAY);
    if (code === 'exec.round') {
      let byDay = this.exec.get(subject);
      if (!byDay) this.exec.set(subject, (byDay = new Map()));
      const e = byDay.get(day) ?? { units: 0, attacked: 0, fighting: 0, refused: 0, crowded: 0, moving: 0, notReady: 0, behind: 0, noWay: 0, rounds: 0 };
      e.units = Math.max(e.units, Number(data.units));
      for (const k of ['attacked', 'fighting', 'refused', 'crowded', 'moving', 'notReady', 'behind', 'noWay'] as const) e[k] += Number(data[k]);
      e.rounds++;
      byDay.set(day, e);
      return;
    }
    if (code === 'battle.fellBack' || code === 'battle.cutOff' || code === 'battle.routed' || code === 'battle.overrun') {
      const b = this.broken.get(country) ?? { fellBack: 0, cutOff: 0, routed: 0, overrun: 0, again1: 0, again3: 0, again7: 0, units: new Set<string>() };
      if (code === 'battle.fellBack') b.fellBack++;
      else if (code === 'battle.routed') b.routed++;
      else if (code === 'battle.overrun') b.overrun++;
      else b.cutOff++;
      // Broken again soon after the last time: a formation chased and broken while still reeling.
      const last = this.lastBreak.get(subject);
      if (last !== undefined) {
        if (hour - last <= 24) b.again1++;
        if (hour - last <= 72) b.again3++;
        if (hour - last <= 168) b.again7++;
      }
      this.lastBreak.set(subject, hour);
      b.units.add(subject);
      this.broken.set(country, b);
      return;
    }
    if (code === 'army.redraw') {
      let m = this.redraws.get(subject);
      if (!m) this.redraws.set(subject, (m = new Map()));
      const w = String(data.why);
      const why = w.startsWith('its enemy changed') ? 'its enemy changed' : w.startsWith('it lacked') ? 'a drawn state was missing' : w.endsWith('no longer touches the enemy') ? 'a state no longer touched the enemy' : w;
      m.set(why, (m.get(why) ?? 0) + 1);
    }
    if (code === 'refill.limit') {
      let m = this.refill.get(country);
      if (!m) this.refill.set(country, (m = new Map()));
      for (const part of String(data.byKind).split(', ')) {
        const at = part.lastIndexOf(' ');
        m.set(part.slice(0, at), (m.get(part.slice(0, at)) ?? 0) + Number(part.slice(at + 1)));
      }
      this.refillDays.set(country, (this.refillDays.get(country) ?? 0) + 1);
      return;
    }
    // A span is one subject's run of the same reason. An army's offensive notes share one slot
    // (one of them a day); the plan of theatres is the same span while the main effort stays.
    const slot = `${country}|${subject}|${OFFENSIVE(code) ? 'off' : code}`;
    const sameAs = code === 'plan.theatres' ? String(data.main) : code === 'army.theatre' ? `${data.theatre}${data.role}` : code === 'line.short' ? String(data.resource) : '';
    const was = this.open.get(slot);
    if (was && was.code === code && (sameAs === '' || sameKey(was, code) === sameAs) && day - Math.floor(was.to / HOURS_PER_DAY) <= 1) {
      if (day !== Math.floor(was.to / HOURS_PER_DAY)) was.days++;
      was.to = hour;
      was.last = data;
      return;
    }
    const span: Span = { country, subject, code, from: hour, to: hour, days: 1, first: data, last: data };
    this.spans.push(span);
    this.open.set(slot, span);
  }
}

function sameKey(s: Span, code: string): string {
  const d = s.first;
  return code === 'plan.theatres' ? String(d.main) : code === 'army.theatre' ? `${d.theatre}${d.role}` : code === 'line.short' ? String(d.resource) : '';
}

export interface WhyParams {
  /** A quick war's saved world, or a whole game from a start. */
  war?: QuickWar;
  start?: '1936' | '1939';
  seed: number;
  fresh?: boolean;
  sets: string[];
  attacker: string;
  defender: string;
  /** The objective: a state ID (the defender's capital's state when absent). */
  objective?: string;
  until?: string;
  /** Play on after the objective falls, to see whether the defender gives up. */
  through?: boolean;
}

export interface WhyResult { file: string; headline: string }

/** Plays the war with the diary open and writes reports/why/<name>.md. */
/** What the report keeps of each day. */
interface Day { hour: number; atWar: boolean; pocketed: number; pockets: number; cut?: Cut; will?: { support: number; parts: string; pressure: number; line: number }; held: number; total: number; att: number; def: number; attStrength: number; near: number; away: Map<string, number>; loose: number; strays: Map<string, number>; others: string[] }
/** "At the border": within this many provinces of the defender's ground. */
const NEAR_HOPS = 2;

export function playWhy(world: World, p: WhyParams): WhyResult {
  let session: GameSession;
  if (p.war) {
    const spec = WARS[p.war];
    const save = savedWorld(world, spec, p.war, p.seed, p.fresh === true);
    applySets(world, p.sets);
    session = new GameSession(loadGame(save), RULES, world.land);
    session.aiCountries = sortedIds(session.state.countries);
  } else {
    applySets(world, p.sets);
    session = computerGame(world, p.seed, p.start ?? '1936');
  }
  const until = p.until ?? (p.war ? WARS[p.war].until : '1942-01-01');
  const name = `${p.war ?? p.start ?? '1936'}-${p.attacker}-${p.defender}-seed${p.seed}`;
  const text = whyOfSession(world, session, { ...p, until });
  const dir = join(process.cwd(), 'reports', 'why');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${name}.md`);
  writeFileSync(file, text.body);
  return { file, headline: text.headline };
}

/** What `whyOfSession` needs: the two sides, the objective state (the defender's capital's when absent), the last day to play. */
export interface WhyWatch { sets?: string[]; attacker: string; defender: string; objective?: string; until: string; through?: boolean; seed?: number; war?: QuickWar; start?: string }

/**
 * Plays an existing session on to `until` (or until the objective falls, or past it with
 * `through` until the defender gives up) with the computer's diary open, and returns the why
 * report as Markdown. The session is advanced; the rules never read the diary, so the game
 * plays out as it would have without it.
 */
export function whyOfSession(world: World, session: GameSession, p: WhyWatch): { body: string; headline: string } {
  const end = dayFromText(p.until) * HOURS_PER_DAY;
  const watch = watchWhy(world, session, p);
  try {
    while (session.state.hour < end) {
      session.advance(HOURS_PER_DAY);
      if (watch.day()) break;
    }
  } finally {
    watch.detach();
  }
  return watch.finish();
}

/**
 * The why report for a game another tool plays day by day itself (the Tuning Lab): opens the
 * diary, `day()` after each day played (true once the objective fell, without `through`, or the
 * defender left the war: where whyOfSession stops), `finish()` for the report; `detach()` closes
 * the diary (finish does too). The diary is never read by the rules, so the game is unchanged.
 */
/** The diaries listening now: several wars of one game can be followed at once, each keeper taking its own countries' notes. */
const listening = new Set<Diary>();
/** Adds a diary (a decision scorecard, say) to the ones listening; the function returned takes it off again. */
export function listen(diary: Diary): () => void {
  listening.add(diary);
  rewire();
  return () => { listening.delete(diary); rewire(); };
}
function rewire(): void {
  if (listening.size === 0) setDiary(null);
  else if (listening.size === 1) setDiary([...listening][0]!);
  else { const all = [...listening]; setDiary({ note: (hour, country, subject, code, data) => { for (const k of all) k.note(hour, country, subject, code, data); } }); }
}

export function watchWhy(world: World, session: GameSession, p: WhyWatch): { day: () => boolean; finish: (seen?: { fell?: string }) => { body: string; headline: string; measures: Record<string, number> }; detach: () => void } {
  const until = p.until;
  const keeper = new DiaryKeeper(new Set([p.attacker, p.defender]));
  const land = world.land;
  const stateName = (id: string) => world.map.states.find((s) => s.id === id)?.name ?? id;
  const provinceName = (prov: number) => { const s = land.state[prov]; return s ? `${stateName(s)} (${s})` : `province ${prov}`; };
  const objectiveOf = (s: GameState) => p.objective ?? (land.state[s.countries[p.defender]?.capital ?? 0] ?? '');
  const objective = objectiveOf(session.state);
  const objectiveProvinces = land.provincesOfState[objective] ?? [];
  // Daily picture kept beside the diary: who holds the objective, war or not, formations on each side.
  const daily: Day[] = [];
  let fell = '', gaveUp = '';
  listening.add(keeper);
  rewire();
  let stopped = false;
  const day = (): boolean => {
    if (stopped) return true;
    {
      const s = session.state;
      const war = !!s.countries[p.defender] && !!s.countries[p.attacker] && atWar(s, p.attacker, p.defender);
      let heldBy = 0;
      for (const prov of objectiveProvinces) if (s.control[prov] === p.attacker) heldBy++;
      let att = 0, def = 0, sum = 0;
      for (const u of Object.values(s.units)) {
        if (u.owner === p.attacker) { att++; sum += u.strengthMilli; } else if (u.owner === p.defender) def++;
      }
      // Where the attacker's formations stand: within two provinces of the defender's ground, or
      // elsewhere (by the country whose state they stand in); and enemy formations loose on its own ground.
      const H = holdersOf(s, land);
      const hops = new Int8Array(land.neighbours.length).fill(-1);
      let ring: number[] = [];
      for (let q = 1; q < H.length; q++) if (H[q] === p.defender) { hops[q] = 0; ring.push(q); }
      for (let d = 1; d <= NEAR_HOPS && ring.length > 0; d++) {
        const next: number[] = [];
        for (const q of ring) for (const n of land.neighbours[q]!) if (hops[n] === -1) { hops[n] = d; next.push(n); }
        ring = next;
      }
      let near = 0, loose = 0;
      const away = new Map<string, number>();
      const strays = new Map<string, number>();
      for (const u of Object.values(s.units)) {
        const st = land.state[u.province] ?? '';
        if (u.owner === p.attacker) {
          if (hops[u.province]! >= 0) near++;
          else { const k = st.split('-')[0]!; away.set(k, (away.get(k) ?? 0) + 1); }
        } else if (s.states[st]?.owner === p.attacker && atWar(s, p.attacker, u.owner)) { loose++; strays.set(st, (strays.get(st) ?? 0) + 1); }
      }
      // Other enemies whose ground touches the attacker's: the wars that can hold its formations.
      const touching = new Map<string, number>();
      for (let q = 1; q < H.length; q++) {
        if (H[q] !== p.attacker) continue;
        for (const n of land.neighbours[q]!) { const h = H[n]!; if (h !== '' && h !== p.attacker && h !== p.defender && atWar(s, p.attacker, h)) touching.set(h, (touching.get(h) ?? 0) + 1); }
      }
      const others = [...touching].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([c]) => c);
      // The defender's will to fight: war support (and what moves it) and how near it is to giving up.
      const support = land.politicsRules && s.politics[p.defender] ? warSupportOf(s, land.politicsRules, p.defender) : undefined;
      const give = war ? surrenderTable(s, land, PEACE_RULES).get(p.defender) : undefined;
      const will = support && give ? { support: support.totalMilli, parts: support.parts.filter((x) => x.milli < 0).map((x) => `${x.key} ${(x.milli / 10).toFixed(0)}%`).join(', '), pressure: give.pressureMilli, line: give.limitMilli } : undefined;
      // The defender's formations cut off from their capital (in a pocket), and in how many pockets.
      let pocketed = 0, pockets = 0;
      if (war) for (const line of supplyTable(s, land, new Set([p.defender])).values()) if (line.pocket && line.formations > 0) { pocketed += line.formations; pockets++; }
      // Once a month: the deepest cut to be had, to see whether pockets were there for the taking.
      const cut = war && daily.length % 30 === 0 ? bestCut(s, land, H, p.attacker, p.defender, 6) : undefined;
      daily.push({ cut, pocketed, pockets, will, hour: s.hour, atWar: war, held: heldBy, total: objectiveProvinces.length, att, def, attStrength: att ? Math.round(sum / att) : 0, near, away, loose, strays, others });
      // Gone, or out of the war once it was in it (a surrender ends the war; the country lives on as a puppet or rump).
      if (!s.countries[p.defender] || (!war && daily.some((d) => d.atWar))) { gaveUp = dateOf(s.hour); if (!s.countries[p.defender]) fell ||= gaveUp; stopped = true; return true; }
      if (objectiveProvinces.length > 0 && heldBy * 2 > objectiveProvinces.length) { fell ||= dateOf(s.hour); if (!p.through) { stopped = true; return true; } }
    }
    return false;
  };
  let open = true;
  const detach = () => { if (open) { open = false; listening.delete(keeper); rewire(); } };
  // `seen.fell`: the caller judged the objective fallen itself (the Tuning Lab stops when the capital's province falls).
  const finish = (seen: { fell?: string } = {}) => {
    detach();
    if (seen.fell) fell ||= seen.fell;
    const firstWar = daily.find((d) => d.atWar)?.hour;
    return { ...writeReport(world, session.state, keeper, daily, p, { objective, objectiveName: stateName(objective), fell, gaveUp, until, provinceName, stateName }), measures: diaryMeasures(keeper, [p.attacker, p.defender], firstWar) };
  };
  return { day, finish, detach };
}

// ---- Wording -------------------------------------------------------------------------------------

function fill(code: string, data: DiaryData, extra: Record<string, string> = {}): string {
  const template = DIARY_CODES[code] ?? code;
  return template.replace(/\{(\w+)\}/g, (_, k: string) => {
    if (extra[k] !== undefined) return extra[k]!;
    const v = data[k];
    if (v === undefined) return '?';
    if (k.endsWith('Milli') && typeof v === 'number') return (v / 1000).toFixed(2);
    return String(v);
  });
}

/** Plain words for the offensive reason codes, grouped as the summary counts them. */
const BUCKET: Record<string, string> = {
  'off.go': 'attacking', 'off.running': 'attacking',
  'off.wait.odds': 'waiting: odds too poor', 'off.wait.plan': 'waiting: plan not ready', 'off.wait.contact': 'waiting: not touching the enemy toward its target', 'off.wait.war': 'waiting on the border: war not begun',
  'off.hold.short': 'holding: short of men', 'off.halt.short': 'holding: short of men',
  'off.hold.holding': 'holding: not the main effort', 'off.halt.holding': 'holding: not the main effort',
  'off.hold.org': 'holding: resting', 'off.halt.worn': 'holding: worn out',
  'off.target': 'choosing a target', 'off.noTarget': 'no target left',
};

/** Short names for the offensive reason groups, as measure names (`diary.DEU.days.waitOdds`). */
const BUCKET_KEY: Record<string, string> = {
  attacking: 'attacking', 'waiting: odds too poor': 'waitOdds', 'waiting: plan not ready': 'waitPlan', 'waiting: not touching the enemy toward its target': 'waitContact',
  'waiting on the border: war not begun': 'waitWar', 'holding: short of men': 'holdShort', 'holding: not the main effort': 'holdNotMain', 'holding: resting': 'holdResting',
  'holding: worn out': 'holdWorn', 'choosing a target': 'choosing', 'no target left': 'noTarget',
};
const EXEC_KEYS = ['attacked', 'fighting', 'refused', 'crowded', 'moving', 'notReady', 'behind', 'noWay'] as const;
const EXEC_WORDS: Record<(typeof EXEC_KEYS)[number], string> = {
  attacked: 'attacked', fighting: 'were still attacking', refused: 'were held back by odds', crowded: 'were crowded out', moving: 'were marching on own ground',
  notReady: 'were not rested', behind: 'were behind the spearhead', noWay: 'had no enemy between them and the target',
};

/**
 * The diary as numbers, for many games at once (the tuning sweep charts and correlates them with
 * the settings). Per country: share of its armies' war days by offensive reason, share of attack
 * orders by what each formation did, formations broken by how, days rebuilding was held back, and
 * fronts redrawn. Shares are whole percent.
 */
export function diaryMeasures(keeper: DiaryKeeper, countries: string[], fromHour?: number): Record<string, number> {
  const out: Record<string, number> = {};
  for (const c of countries) {
    const days: Record<string, number> = {};
    let all = 0;
    for (const s of keeper.spans) {
      if (s.country !== c || !OFFENSIVE(s.code) || (fromHour !== undefined && s.to < fromHour)) continue;
      const k = BUCKET_KEY[BUCKET[s.code] ?? ''] ?? 'other';
      days[k] = (days[k] ?? 0) + s.days;
      all += s.days;
    }
    for (const k of new Set(Object.values(BUCKET_KEY))) out[`diary.${c}.days.${k}`] = all === 0 ? 0 : Math.round(((days[k] ?? 0) * 100) / all);
    const ex: Record<string, number> = {};
    let orders = 0;
    for (const [army, byDay] of keeper.exec) {
      if (keeper.owner.get(army) !== c) continue;
      for (const e of byDay.values()) for (const k of EXEC_KEYS) { ex[k] = (ex[k] ?? 0) + e[k]; orders += e[k]; }
    }
    for (const k of EXEC_KEYS) out[`diary.${c}.orders.${k}`] = orders === 0 ? 0 : Math.round(((ex[k] ?? 0) * 100) / orders);
    const b = keeper.broken.get(c);
    out[`diary.${c}.broken.fellBack`] = b?.fellBack ?? 0;
    out[`diary.${c}.broken.surrendered`] = (b?.cutOff ?? 0) + (b?.routed ?? 0) + (b?.overrun ?? 0);
    out[`diary.${c}.broken.again3`] = b?.again3 ?? 0;
    out[`diary.${c}.refillHeldDays`] = keeper.refillDays.get(c) ?? 0;
    let redraws = 0;
    for (const [army, m] of keeper.redraws) if (keeper.owner.get(army) === c) for (const n of m.values()) redraws += n;
    out[`diary.${c}.redraws`] = redraws;
  }
  return out;
}

/** Plain label and unit for a measure from diaryMeasures, or undefined. */
export function describeDiaryMeasure(name: string): { label: string; unit: string; note?: string } | undefined {
  const m = /^diary\.([A-Z]{3}(?:_R)?)\.(.+)$/.exec(name);
  if (!m) return undefined;
  const [, c, rest] = m;
  if (rest!.startsWith('days.')) {
    const k = rest!.slice(5);
    const words = Object.entries(BUCKET_KEY).find(([, v]) => v === k)?.[0] ?? k;
    return { label: `${c}: share of its armies' war days ${words}`, unit: '%', note: "from the computer's diary (off.* notes)" };
  }
  if (rest!.startsWith('orders.')) {
    const k = rest!.slice(7) as (typeof EXEC_KEYS)[number];
    return { label: `${c}: share of attack orders where formations ${EXEC_WORDS[k] ?? k}`, unit: '%', note: "from the computer's diary (exec.round)" };
  }
  const fixed: Record<string, { label: string; unit: string }> = {
    'broken.fellBack': { label: 'formations broken in battle that fell back', unit: 'breaks' },
    'broken.surrendered': { label: 'formations broken and surrendered (cut off, routed or run down)', unit: 'formations' },
    'broken.again3': { label: 'formations broken again within 3 days of the last break', unit: 'breaks' },
    refillHeldDays: { label: 'days rebuilding formations was held back (equipment or men short)', unit: 'days' },
    redraws: { label: 'times its armies\' fronts were redrawn', unit: 'redraws' },
  };
  const f = fixed[rest!];
  return f ? { label: `${c}: ${f.label}`, unit: f.unit, note: "from the computer's diary" } : { label: name, unit: '' };
}

interface Ctx { objective: string; objectiveName: string; fell: string; gaveUp: string; until: string; provinceName: (p: number) => string; stateName: (id: string) => string }

function writeReport(world: World, state: GameState, keeper: DiaryKeeper, daily: Day[], p: WhyWatch & { sets?: string[] }, ctx: Ctx): { body: string; headline: string } {
  const A = p.attacker, D = p.defender;
  const lines: string[] = [];
  const warDays = daily.filter((d) => d.atWar);
  const firstWar = warDays[0];
  const extra = (data: DiaryData): Record<string, string> => ({
    target: typeof data.target === 'number' && data.target > 0 ? ctx.provinceName(data.target) : String(data.target ?? ''),
    state: data.state ? ctx.stateName(String(data.state)) : '',
  });
  const inWar = (s: Span) => !firstWar || s.to >= firstWar.hour;
  const spansOf = (country: string) => keeper.spans.filter((s) => s.country === country && inWar(s));
  const objectiveWords = `${ctx.objectiveName} (${ctx.objective})`;
  lines.push(`# Why: ${world.names[A] ?? A} against ${world.names[D] ?? D}${p.seed !== undefined ? `, seed ${p.seed}` : ''}`);
  lines.push('');
  lines.push(`Objective: ${objectiveWords}. ${ctx.fell ? `**Fell ${ctx.fell}.**` : `**Not taken by ${ctx.until}.**`}${p.through ? (ctx.gaveUp ? ` **${p.defender} gave up ${ctx.gaveUp}.**` : ` **${p.defender} still fighting on ${ctx.until}.**`) : ''} ${firstWar ? `War from ${dateOf(firstWar.hour)}, ${warDays.length} days.` : '**The two were never at war.**'}`);
  if (p.sets?.length) lines.push(`Settings: ${p.sets.join(', ')}`);
  lines.push('');

  // ---- The chain: armies -> main effort -> aim -> go -> attack -> full strength ------------------------
  const chain: { link: string; ok: boolean; detail: string }[] = [];
  const atk = spansOf(A);
  chain.push({ link: 'At war', ok: !!firstWar, detail: firstWar ? `from ${dateOf(firstWar.hour)}` : 'never' });
  // Deployment: an offensive starts from the border. Formations far from it on the first day are
  // weeks of marching away (a province takes days on foot), or held by another war.
  if (firstWar) {
    const month = warDays[Math.min(warDays.length - 1, 30)]!;
    const top = (m: Map<string, number>) => [...m].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, n]) => `${world.names[k] ?? k} ${n}`).join(', ');
    const othersText = firstWar.others.length ? `; other enemies touching its ground: ${firstWar.others.slice(0, 6).map((c) => world.names[c] ?? c).join(', ')}` : '';
    chain.push({
      link: 'Formations at the border when war began',
      ok: firstWar.near * 2 >= firstWar.att,
      detail: `${firstWar.near} of ${firstWar.att} within ${NEAR_HOPS} provinces of ${D}'s ground on ${dateOf(firstWar.hour)} (a month on: ${month.near} of ${month.att}); the rest stood in ${top(firstWar.away) || 'nowhere'}${othersText}`,
    });
    const avgLoose = Math.round(warDays.reduce((n, d) => n + d.loose, 0) / warDays.length);
    chain.push({
      link: 'Own ground clear of enemy formations',
      ok: firstWar.loose <= 2 && avgLoose <= 2,
      detail: `${firstWar.loose} enemy formations stood on ${A}'s own ground when war began (average ${avgLoose} during it)${firstWar.strays.size ? `: ${[...firstWar.strays].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([st, n]) => `${ctx.stateName(st)} ${n}`).join(', ')}` : ''}`,
    });
  }
  // Main effort.
  const theatreSpans = atk.filter((s) => s.code === 'plan.theatres');
  let mainDays = 0, otherDays = 0;
  const mainElsewhere = new Map<string, number>();
  for (const s of theatreSpans) {
    const main = String(s.first.main);
    if (main.split('+').includes(D)) mainDays += s.days;
    else { otherDays += s.days; mainElsewhere.set(main, (mainElsewhere.get(main) ?? 0) + s.days); }
  }
  const elsewhere = [...mainElsewhere].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([m, d]) => `${m} ${d} days`).join(', ');
  chain.push({ link: `Main effort against ${D}`, ok: mainDays >= otherDays, detail: `${mainDays} of ${mainDays + otherDays} days${elsewhere ? `; elsewhere: ${elsewhere}` : ''}` });
  // Armies facing the defender and what they did.
  const facing = new Map<string, number>();
  for (const s of atk.filter((s) => s.code === 'army.theatre' && String(s.first.theatre).split('+').includes(D))) facing.set(s.subject, (facing.get(s.subject) ?? 0) + s.days);
  const armyIds = [...facing.keys()].sort();
  const buckets = new Map<string, number>();
  let armyDays = 0;
  for (const s of atk.filter((s) => OFFENSIVE(s.code) && facing.has(s.subject))) {
    const b = BUCKET[s.code] ?? s.code;
    buckets.set(b, (buckets.get(b) ?? 0) + s.days);
    armyDays += s.days;
  }
  const attacking = buckets.get('attacking') ?? 0;
  const bucketText = [...buckets].sort((a, b) => b[1] - a[1]).map(([b, d]) => `${b} ${pct(d, armyDays)}`).join(', ');
  chain.push({ link: `Armies facing ${D}`, ok: armyIds.length > 0, detail: `${armyIds.length} armies (${armyIds.join(', ') || 'none'})` });
  chain.push({ link: 'Those armies attack', ok: attacking * 3 >= armyDays, detail: `army-days: ${bucketText || 'none recorded'}` });
  // When ordered to attack, did formations go in?
  let units = 0, attacked = 0, fighting = 0, refused = 0, crowded = 0, moving = 0, notReady = 0, behind = 0, noWay = 0;
  for (const id of armyIds) for (const e of keeper.exec.get(id)?.values() ?? []) {
    units += e.units * e.rounds; attacked += e.attacked; fighting += e.fighting; refused += e.refused; crowded += e.crowded; moving += e.moving; notReady += e.notReady; behind += e.behind; noWay += e.noWay;
  }
  chain.push({
    link: 'Formations go in when ordered',
    ok: units === 0 ? false : (attacked + fighting) * 4 >= units,
    detail: units === 0 ? 'never ordered' : `of ${units} formation-rounds: started an attack ${pct(attacked, units)}, still in an attack ${pct(fighting, units)}, held back by odds ${pct(refused, units)}, crowded out ${pct(crowded, units)}, marching on own ground ${pct(moving, units)}, not rested ${pct(notReady, units)}, behind the spearhead ${pct(behind, units)}, no enemy toward the target ${pct(noWay, units)}`,
  });
  // Beaten defenders destroyed: an army pushed back but never cut off is never beaten.
  const broke = keeper.broken.get(D) ?? { fellBack: 0, cutOff: 0, routed: 0, overrun: 0, again1: 0, again3: 0, again7: 0, units: new Set<string>() };
  const breaks = broke.fellBack + broke.cutOff + broke.routed + broke.overrun;
  const defStart = warDays[0]?.def ?? 0, defEnd = warDays[warDays.length - 1]?.def ?? 0;
  chain.push({
    link: 'Beaten defenders are destroyed',
    ok: breaks > 0 && (broke.cutOff + broke.routed + broke.overrun) * 5 >= breaks,
    detail: `${D}'s formations broke ${breaks} times: fell back ${broke.fellBack}, cut off and surrendered ${broke.cutOff}, routed (broken again before it could rally) ${broke.routed}, run down falling back ${broke.overrun}, destroyed in all ${pct(broke.cutOff + broke.routed + broke.overrun, Math.max(1, breaks))}; ${broke.units.size} different formations broke; broken again within a day of the last time ${broke.again1}, within 3 days ${broke.again3}, within a week ${broke.again7}; ${D} had ${defStart} formations when the war began and ${defEnd} at the end; most ever cut off in pockets at once: ${Math.max(0, ...warDays.map((d) => d.pocketed))}`,
  });
  // Fronts that stay put: every redraw sends formations walking to new places.
  let redraws = 0;
  const redrawWhy = new Map<string, number>();
  for (const id of armyIds) for (const [why, n] of keeper.redraws.get(id) ?? []) { redraws += n; redrawWhy.set(why, (redrawWhy.get(why) ?? 0) + n); }
  const armyMonths = Math.max(1, (armyIds.length * warDays.length) / 30);
  chain.push({ link: 'Fronts stay put', ok: redraws <= armyMonths * 2, detail: `${redraws} redraws over ${Math.round(armyMonths)} army-months (${[...redrawWhy].sort((a, b) => b[1] - a[1]).map(([w, n]) => `${w} ${n}`).join(', ') || 'none'})` });
  // Strength.
  const avgStrength = warDays.length ? Math.round(warDays.reduce((n, d) => n + d.attStrength, 0) / warDays.length) : 0;
  const refill = keeper.refill.get(A);
  const refillText = refill ? [...refill].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([c, n]) => `${c} ${n}`).join(', ') : '';
  chain.push({ link: 'Formations at strength', ok: avgStrength >= 800, detail: `average ${(avgStrength / 10).toFixed(0)}% during the war${refillText ? `; formation-days held back from rebuilding by: ${refillText}` : ''}` });
  const starved = atk.filter((s) => s.code === 'line.short');
  if (starved.length) {
    const byLine = new Map<string, { days: number; resource: string; share: number }>();
    for (const s of starved) {
      const k = String(s.first.equipment), was = byLine.get(k);
      byLine.set(k, { days: (was?.days ?? 0) + s.days, resource: String(s.last.resource), share: Number(s.last.shareMilli) });
    }
    chain.push({ link: 'Factories have their materials', ok: false, detail: [...byLine].sort((a, b) => b[1].days - a[1].days).slice(0, 5).map(([e, v]) => `${e} short of ${v.resource} ${v.days} days (at ${(v.share / 10).toFixed(0)}%)`).join('; ') });
  } else chain.push({ link: 'Factories have their materials', ok: true, detail: 'no line short' });
  const broken = chain.find((c) => !c.ok);
  const headline = ctx.fell ? `${ctx.objectiveName} fell ${ctx.fell}${p.through ? (ctx.gaveUp ? `; ${p.defender} gave up ${ctx.gaveUp}` : `; ${p.defender} still fighting`) : ''}` : broken ? `${ctx.objectiveName} held: first broken link "${broken.link}" (${broken.detail.slice(0, 160)})` : `${ctx.objectiveName} held, every link looks sound: look at the battles`;
  lines.push('## The chain from armies to the objective');
  lines.push('');
  lines.push('Each link must hold for the objective to fall. The first broken one is where to look.');
  lines.push('');
  lines.push('| | Link | What happened |');
  lines.push('|---|---|---|');
  for (const c of chain) lines.push(`| ${c.ok ? 'ok' : '**broken**'} | ${c.link} | ${c.detail} |`);
  lines.push('');
  lines.push(`**${headline}.**`);
  lines.push('');

  // ---- Main effort over time ---------------------------------------------------------------------
  for (const [who, side] of [[A, 'attacker'], [D, 'defender']] as const) {
    const sp = spansOf(who);
    lines.push(`## ${world.names[who] ?? who} (${side}): war plan`);
    lines.push('');
    for (const s of sp.filter((s) => s.code === 'plan.theatres').slice(0, 40)) {
      lines.push(`- ${dateOf(s.from)} to ${dateOf(s.to)} (${s.days} d): ${fill(s.code, s.last)}`);
    }
    lines.push('');
    lines.push(`## ${world.names[who] ?? who}: each army, day by day`);
    lines.push('');
    const armies = [...new Set(sp.filter((s) => s.subject !== '' && (OFFENSIVE(s.code) || s.code === 'army.theatre')).map((s) => s.subject))].sort();
    for (const id of armies) {
      const mine = sp.filter((s) => s.subject === id && (OFFENSIVE(s.code) || s.code === 'army.theatre' || s.code === 'army.redraw')).sort((a, b) => a.from - b.from);
      const ex = keeper.exec.get(id);
      let eu = 0, ea = 0;
      for (const e of ex?.values() ?? []) { eu += e.units * e.rounds; ea += e.attacked; }
      const rd = [...(keeper.redraws.get(id) ?? [])].reduce((n, [, k]) => n + k, 0);
      lines.push(`### ${id}${ex ? ` (when ordered to attack: ${pct(ea, eu)} of formation-rounds started an attack)` : ''}${rd ? `, front redrawn ${rd} times` : ''}`);
      lines.push('');
      for (const s of mine.slice(0, 60)) lines.push(`- ${dateOf(s.from)}${s.days > 1 ? ` to ${dateOf(s.to)} (${s.days} d)` : ''}: ${fill(s.code, s.last, extra(s.last))}`);
      if (mine.length > 60) lines.push(`- ... ${mine.length - 60} more`);
      lines.push('');
    }
  }
  // ---- Objective and forces over time ---------------------------------------------------------------
  lines.push('## Forces, monthly');
  lines.push('');
  lines.push(`| Date | At war | ${A} formations | ${A} avg strength | ${D} formations | objective provinces held by ${A} | ${D} formations in pockets | ${D} war support (what lowers it) | ${D} surrender: pressure / line |`);
  lines.push('|---|---|---|---|---|---|---|---|---|');
  for (let i = 0; i < daily.length; i += 30) {
    const d = daily[i]!;
    const will = d.will ? [`${(d.will.support / 10).toFixed(0)}%${d.will.parts ? ` (${d.will.parts})` : ''}`, `${(d.will.pressure / 10).toFixed(0)}% / ${(d.will.line / 10).toFixed(0)}%`] : ['', ''];
    lines.push(`| ${dateOf(d.hour)} | ${d.atWar ? 'yes' : 'no'} | ${d.att} | ${(d.attStrength / 10).toFixed(0)}% | ${d.def} | ${d.held} of ${d.total} | ${d.pocketed}${d.pockets ? ` in ${d.pockets}` : ''} | ${will[0]} | ${will[1]} |`);
  }
  lines.push('');
  lines.push('## Pockets to be had, monthly');
  lines.push('');
  lines.push(`The best single drive into ${D}'s ground (up to 6 provinces deep): taking the provinces on the way would leave this many of ${D}'s formations with no way overland to their capital. Measured only; the computer does not plan this way.`);
  lines.push('');
  lines.push(`| Date | Drive to | Provinces deep | ${D} formations it would cut off |`);
  lines.push('|---|---|---|---|');
  for (const d of daily) if (d.cut) lines.push(`| ${dateOf(d.hour)} | ${ctx.provinceName(d.cut.to)} | ${d.cut.depth} | ${d.cut.formations} of ${d.cut.of} |`);
  lines.push('');
  lines.push('Diary codes and their words: `src/sim/diary.ts` (DIARY_CODES). Made by `npm run why`.');
  return { body: lines.join('\n') + '\n', headline };
}

function pct(n: number, of: number): string {
  if (of <= 0 || n === 0) return '0%';
  const v = (n * 100) / of;
  return v < 10 ? `${v.toFixed(1)}%` : `${Math.round(v)}%`;
}

