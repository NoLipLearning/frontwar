// The computer's eyes on set dates: for each great power, what it meant to do and where its army
// stood, read from the state alone (read only, like the diary). The Tuning Lab writes one snapshot
// per date into each whole game's story, so a study shows the plan beside the result: posture and
// rival, each army's front, plan and target, and how many formations stood within reach of each
// enemy against how many of that enemy's stood within reach of its own ground.
import { atWar, dayFromText, holdersOf, sortedIds, type GameState, type LandData } from '../../src/sim';

/** The dates the war-planning review picked: war in Europe, the West, Barbarossa, Moscow, Normandy. */
export const EYES_DATES = ['1939-09-01', '1940-05-10', '1941-06-22', '1941-12-01', '1944-06-01'];

export interface EyesArmy { id: string; plan: string; enemy: string; formations: number; target: string; executing: boolean }
export interface EyesFront { enemy: string; ours: number; theirs: number }
export interface EyesCountry { country: string; posture: string; rival: string; formations: number; armies: EyesArmy[]; fronts: EyesFront[]; standing: Record<string, number> }
export interface EyesSnapshot { date: string; countries: EyesCountry[] }

/** Provinces within `hops` of any province `who` holds (its own ground and what it occupies). */
function near(H: string[], land: LandData, who: string, hops: number): Int8Array {
  const seen = new Int8Array(H.length).fill(-1);
  let ring: number[] = [];
  for (let q = 1; q < H.length; q++) if (H[q] === who) { seen[q] = 0; ring.push(q); }
  for (let d = 1; d <= hops && ring.length; d++) {
    const next: number[] = [];
    for (const q of ring) for (const n of land.neighbours[q]!) if (seen[n] === -1) { seen[n] = d; next.push(n); }
    ring = next;
  }
  return seen;
}

export function eyesSnapshot(s: GameState, land: LandData, majors: string[], date: string): EyesSnapshot {
  const H = holdersOf(s, land);
  const units = sortedIds(s.units).map((id) => s.units[id]!);
  const countries: EyesCountry[] = [];
  for (const c of majors) {
    if (!s.countries[c]) continue;
    const plan = s.strategy?.[c];
    const armies: EyesArmy[] = [];
    for (const id of sortedIds(s.armies)) {
      const a = s.armies[id]!;
      if (a.owner !== c) continue;
      armies.push({ id, plan: a.invasion ? 'landing' : a.plan, enemy: a.enemy, formations: a.units.length, target: a.target ? (land.state[a.target] ?? String(a.target)) : '', executing: a.executing });
    }
    const mine = units.filter((u) => u.owner === c);
    const standing: Record<string, number> = {};
    for (const u of mine) { const k = (H[u.province] || '?'); standing[k] = (standing[k] ?? 0) + 1; }
    const fronts: EyesFront[] = [];
    const enemies = sortedIds(s.countries).filter((e) => e !== c && atWar(s, c, e) && majors.includes(e));
    if (enemies.length) {
      const ownReach = near(H, land, c, 2);
      for (const e of enemies) {
        const reach = near(H, land, e, 2);
        fronts.push({ enemy: e, ours: mine.filter((u) => reach[u.province]! >= 0).length, theirs: units.filter((u) => u.owner === e && ownReach[u.province]! >= 0).length });
      }
    }
    countries.push({ country: c, posture: plan?.posture ?? '', rival: plan?.rival ?? '', formations: mine.length, armies, fronts, standing });
  }
  return { date, countries };
}

/** Days (from 1936) of the snapshot dates, for a per-day hook. */
export const EYES_DAYS = EYES_DATES.map((d) => dayFromText(d));

export function eyesMarkdown(snaps: EyesSnapshot[]): string {
  if (!snaps.length) return '';
  const L = ['### The computer\'s eyes', '', 'What each great power meant to do and where its formations stood, on dates the war turned. "Near" is within two provinces of the other side\'s ground.', ''];
  for (const snap of snaps) {
    L.push(`**${snap.date}**`, '', '| | posture, rival | formations | standing on (top 4) | armies: plan v enemy (formations) → target | at war: ours near them / theirs near us |', '|---|---|---|---|---|---|');
    for (const c of snap.countries) {
      const stand = Object.entries(c.standing).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 4).map(([k, n]) => `${k} ${n}`).join(', ');
      const arm = c.armies.slice(0, 8).map((a) => `${a.plan}${a.enemy ? ` v ${a.enemy}` : ''} (${a.formations})${a.target ? ` → ${a.target}` : ''}${a.executing ? '*' : ''}`).join('; ') + (c.armies.length > 8 ? `; +${c.armies.length - 8} more` : '');
      const fr = c.fronts.map((f) => `${f.enemy} ${f.ours}/${f.theirs}`).join(', ');
      L.push(`| ${c.country} | ${c.posture || '–'}${c.rival ? `, ${c.rival}` : ''} | ${c.formations} | ${stand || '–'} | ${arm || '–'} | ${fr || '–'} |`);
    }
    L.push('');
  }
  L.push('An army marked * was carrying out its offensive.', '');
  return L.join('\n');
}
