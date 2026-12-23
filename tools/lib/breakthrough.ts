// The scripted attack of May 1940: can a well-played offensive win a war under these rules?
// Germany's armies follow a hand-written plan (armour through the Ardennes to the Channel, a second
// army group into the Low Countries, then everything on Paris), given with the same army orders a
// player has. The computer plays everybody else, and Germany's industry and air force. When this
// passes, a failing war is the computer's play; when it fails, the rules are at fault.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { RULES } from '../../src/game/setup';
import { GameSession, HOURS_PER_DAY, atWar, controllerOf, dateFromHour, dayFromText, effectWar, formationRule, loadGame, saveGame, sortedIds, type Command, type GameState, type UnitState } from '../../src/sim';
import { applySets } from './knobs';
import { computerGame, type World } from './world';

export interface BreakthroughParams { seed: number; sets: string[]; fresh?: boolean; until?: string; onDay?: (session: GameSession) => void }
export interface BreakthroughResult {
  seed: number;
  /** Dates, or '' for never: the drive reaches the Channel, Paris is held, France is out of the war. */
  coast: string; paris: string; out: string;
  /** Allied formations (French, British, Belgian, Dutch) destroyed by 60 days after the attack, and by the end. */
  lost60: number; lostEnd: number;
  /** German formations destroyed by the end. */
  germanLost: number;
  /** One line every ten days. */
  log: string[];
  seconds: number;
}

const ME = 'DEU', ALLIES = ['FRA', 'GBR', 'BEL', 'NLD'];
/** The armies take their places from the first day, and attack on the historical one. */
const GATHER = '1940-04-01', ATTACK = '1940-05-10';
/** The Channel coast at the mouth of the Somme, where the panzers arrived on 20 May. */
const CHANNEL = 1266;
const FAST_KM = 60;

const text = (hour: number) => { const d = dateFromHour(hour); return `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`; };
const ownArmyOrder = (c: Command) => 'country' in c && c.country === ME && (c.type.startsWith('war.') || c.type.startsWith('diplomacy.') || c.type.startsWith('army.') || c.type === 'unit.move' || c.type.startsWith('unit.land') || c.type.startsWith('unit.sail'));

interface Group { name: string; sector: string[]; enemy: string; targets: number[]; style: 'broad' | 'spearhead'; units: UnitState[]; army?: string }

/** The world of 1 April 1940 with the Low Countries still at peace: the 1939 start played on by the computer, whose Germany is kept from attacking them early. */
function springWorld(world: World, seed: number, fresh: boolean): string {
  const dir = join(process.cwd(), 'reports', 'quick'), file = join(dir, `breakthrough-spring-seed${seed}.save`);
  if (!fresh && existsSync(file)) return readFileSync(file, 'utf8');
  const session = computerGame(world, seed, '1939');
  // Germany also waits behind its western border once Poland is beaten, as in the winter of 1939-40, so that
  // every world starts the attack with a rested army and the test measures the attack alone.
  session.withhold = (c) => ('country' in c && c.country === ME) && (
    (c.type === 'diplomacy.declareWar' && ['BEL', 'NLD', 'LUX', 'DNK', 'NOR'].includes(c.target))
    || (c.type === 'army.execute' && c.on && session.state.armies[c.army]?.enemy !== 'POL'));
  const target = dayFromText(GATHER) * HOURS_PER_DAY;
  while (session.state.hour < target) session.advance(HOURS_PER_DAY);
  const save = saveGame(session.state);
  mkdirSync(dir, { recursive: true });
  writeFileSync(file, save);
  return save;
}

export function playBreakthrough(world: World, p: BreakthroughParams): BreakthroughResult {
  const t0 = Date.now();
  const save = springWorld(world, p.seed, p.fresh === true);
  applySets(world, p.sets);
  const land = world.land;
  const session = new GameSession(loadGame(save), RULES, land);
  session.aiCountries = sortedIds(session.state.countries);
  const attack = dayFromText(ATTACK) * HOURS_PER_DAY;
  session.withhold = ownArmyOrder;
  const paris = session.state.countries.FRA!.capital, brussels = session.state.countries.BEL!.capital, hague = session.state.countries.NLD!.capital;
  const give = (command: Command) => session.issue(command);
  const mine = () => sortedIds(session.state.units).map((id) => session.state.units[id]!).filter((u) => u.owner === ME);
  const speed = (u: UnitState) => formationRule(session.state, land, u.formation)?.speedKmPerDay ?? 0;

  for (const id of sortedIds(session.state.armies)) if (session.state.armies[id]!.owner === ME) give({ type: 'army.disband', country: ME, army: id });
  session.advance(1);
  const all = mine();
  const fast = all.filter((u) => speed(u) >= FAST_KM), foot = all.filter((u) => speed(u) < FAST_KM);
  const take = (list: UnitState[], n: number) => list.splice(0, n);
  const north = ['NLD-001'], middle = ['LUX-001', 'BEL-001'];
  const groups: Group[] = [];
  const tanks = fast.length;
  // The panzers look for the thinnest part of the whole line, as any player would.
  groups.push({ name: 'panzers', sector: ['NLD-001', 'BEL-001', 'LUX-001'], enemy: '', targets: [CHANNEL, paris], style: 'spearhead', units: [...take(fast, 24)] });
  if (groups[0]!.units.length < 24) groups[0]!.units.push(...take(foot, 24 - groups[0]!.units.length));
  groups.push({ name: 'centre 1', sector: ['NLD-001', 'BEL-001', 'LUX-001'], enemy: '', targets: [CHANNEL, paris], style: 'broad', units: take(foot, 24) });
  groups.push({ name: 'centre 2', sector: middle, enemy: '', targets: [CHANNEL, paris], style: 'broad', units: take(foot, 24) });
  groups.push({ name: 'north', sector: north, enemy: '', targets: [hague, brussels, 184, CHANNEL, paris], style: 'broad', units: take(foot, 24) });
  groups.push({ name: 'Maginot', sector: ['FRA-008', 'FRA-013', 'FRA-014'], enemy: 'FRA', targets: [], style: 'broad', units: take(foot, 16) });
  if (foot.length + fast.length > 0) groups.push({ name: 'north 2', sector: ['BEL-001'], enemy: '', targets: [brussels, 184, CHANNEL, paris], style: 'broad', units: [...take(fast, 24), ...take(foot, 24)].slice(0, 24) });
  for (const g of groups) {
    if (g.units.length === 0) continue;
    const before = new Set(Object.keys(session.state.armies));
    give({ type: 'army.create', country: ME, units: g.units.map((u) => u.id) });
    session.advance(1);
    g.army = Object.keys(session.state.armies).find((id) => !before.has(id) && session.state.armies[id]!.owner === ME);
  }
  const holder = (q: number) => controllerOf(session.state, land, q);
  const front = (g: Group) => {
    if (!g.army || !session.state.armies[g.army]) return;
    // Before the war the front is drawn on the neighbour it will attack.
    const facing = g.enemy || session.state.states[g.sector[0]!]?.owner || 'FRA';
    give({ type: 'army.front', country: ME, army: g.army, enemy: atWar(session.state, ME, 'BEL') && !g.enemy ? '' : facing, sector: g.sector });
  };
  for (const g of groups) front(g);

  const seen = new Map<string, string>();
  const gone: Record<string, number> = {};
  const look = () => {
    const units = session.state.units;
    for (const [id, owner] of seen) if (!units[id]) { gone[owner] = (gone[owner] ?? 0) + 1; seen.delete(id); }
    for (const id in units) { const o = units[id]!.owner; if (o === ME || ALLIES.includes(o)) seen.set(id, o); }
  };
  look();
  const alliedLost = () => ALLIES.reduce((n, c) => n + (gone[c] ?? 0), 0);
  const log: string[] = [`${text(session.state.hour)}: ${all.length} German formations, ${tanks} fast; ${groups.map((g) => `${g.name} ${g.units.length}`).join(', ')}`];
  const count = (s: GameState, c: string) => Object.values(s.units).filter((u) => u.owner === c).length;
  let coast = '', fell = '', out = '', lost60 = 0, begun = false;
  const end = dayFromText(p.until ?? '1940-10-01') * HOURS_PER_DAY;
  while (session.state.hour < end) {
    const s = session.state;
    if (!begun && (s.hour >= attack || atWar(s, ME, 'BEL'))) {
      begun = true;
      for (const c of ['LUX', 'BEL', 'NLD']) if (s.countries[c] && !atWar(s, ME, c)) effectWar(s, RULES, ME, c, false);
      for (const g of groups) front(g);
      session.advance(1);
      log.push(`${text(s.hour)}: the attack begins`);
    }
    // The arrows are drawn as soon as the armies are, so they mass where they will attack.
    if (!begun) for (const g of groups) {
      const army = g.army ? s.armies[g.army] : undefined;
      if (army && g.targets.length > 0 && army.target !== CHANNEL) give({ type: 'army.arrow', country: ME, army: army.id, target: CHANNEL, style: g.style });
    }
    if (begun) for (const g of groups) {
      const army = g.army ? s.armies[g.army] : undefined;
      if (!army || g.targets.length === 0) continue;
      while (g.targets.length > 1 && holder(g.targets[0]!) === ME) { g.targets.shift(); g.sector = []; front(g); session.advance(1); }
      const target = g.targets[0]!;
      if (holder(target) === ME || !atWar(s, ME, holder(target) ?? '')) continue;
      if (army.target !== target) give({ type: 'army.arrow', country: ME, army: army.id, target, style: g.style });
      if (!army.executing) { session.advance(1); give({ type: 'army.execute', country: ME, army: army.id, on: true }); }
    }
    session.advance(HOURS_PER_DAY);
    p.onDay?.(session);
    look();
    if (!coast && holder(CHANNEL) === ME) coast = text(s.hour);
    if (!fell && holder(paris) === ME) fell = text(s.hour);
    if (!out && !atWar(s, ME, 'FRA')) { out = text(s.hour); lost60 ||= alliedLost(); break; }
    const days = Math.floor((s.hour - attack) / HOURS_PER_DAY);
    if (days === 60) lost60 = alliedLost();
    if (days >= 0 && days % 10 === 0) log.push(`${text(s.hour)}: destroyed ${ALLIES.map((c) => `${c} ${gone[c] ?? 0}`).join(' ')}, DEU ${gone[ME] ?? 0}; standing ${ALLIES.map((c) => `${c} ${count(s, c)}`).join(' ')}; armies ${groups.map((g) => `${g.name}>${g.targets[0] ?? 'holds'}`).join(', ')}`);
  }
  return { seed: p.seed, coast, paris: fell, out, lost60, lostEnd: alliedLost(), germanLost: gone[ME] ?? 0, log, seconds: Math.round((Date.now() - t0) / 1000) };
}
