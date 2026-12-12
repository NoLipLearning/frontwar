import { isAlive, sortedIds, type GameState, type LandData } from '../sim';

const KEY = 'frontwar.achievements';

interface Rule {
  id: string;
  test: (state: GameState, player: string, land: LandData | undefined, start: { workshops: number }) => boolean;
}

const industry = (state: GameState, player: string, workshopsOnly = false) => {
  let n = 0;
  for (const id in state.states) if (state.states[id]!.owner === player) n += state.states[id]!.workshops + (workshopsOnly ? 0 : state.states[id]!.arsenals);
  return n;
};
const count = <T,>(record: Record<string, T>, test: (x: T) => boolean) => sortedIds(record).filter((id) => test(record[id]!)).length;

/** Every achievement and what earns it. Their names and descriptions are in war.en.ts (`achievement.<id>`). */
export const ACHIEVEMENTS: Rule[] = [
  { id: 'first_blood', test: (s, p) => s.wars.some((w) => w.split('|').includes(p)) },
  { id: 'conqueror', test: (s, p) => sortedIds(s.states).some((id) => s.states[id]!.owner === p && s.states[id]!.core !== p) },
  { id: 'industrialist', test: (s, p) => industry(s, p) >= 150 },
  { id: 'arsenal', test: (s, p) => industry(s, p) >= 400 },
  { id: 'grand_army', test: (s, p) => count(s.units, (u) => u.owner === p) >= 200 },
  { id: 'marshal', test: (s, p) => count(s.armies, (a) => a.owner === p && a.general.fieldMarshal === true) > 0 },
  { id: 'friends', test: (s, p) => sortedIds(s.diplomacy.factions).some((id) => s.diplomacy.factions[id]!.leader === p && s.diplomacy.factions[id]!.members.length >= 5) },
  { id: 'puppeteer', test: (s, p) => count(s.countries, (c) => c.overlord === p) >= 3 },
  { id: 'volunteer', test: (s, p) => count(s.units, (u) => u.volunteerOf === p) > 0 },
  { id: 'scientist', test: (s, p) => (s.countries[p]?.research.done.length ?? 0) >= 60 },
  { id: 'atom', test: (s, p) => (s.countries[p]?.stockpile.atomic_bomb ?? 0) > 0 },
  { id: 'goals', test: (s, p) => (s.agendas[p]?.done.length ?? 0) >= 20 },
  { id: 'survivor', test: (s, p, land) => !!land && s.hour >= 87672 && isAlive(s, p) },
  { id: 'underdog', test: (s, p, _l, start) => start.workshops > 0 && start.workshops < 15 && industry(s, p, true) >= 60 },
  { id: 'victory', test: (s, p) => s.outcome?.country === p },
];

export function unlockedAchievements(): string[] {
  try {
    const list = JSON.parse((typeof localStorage !== 'undefined' && localStorage.getItem(KEY)) || '[]') as unknown;
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/**
 * Checks the achievements not yet earned and remembers any newly earned in this browser.
 * Returns the new ones. Achievements belong to the person, not to a game, so they are not in the save.
 */
export function checkAchievements(state: GameState, player: string, land: LandData | undefined, start: { workshops: number }): string[] {
  const have = new Set(unlockedAchievements());
  const fresh: string[] = [];
  for (const a of ACHIEVEMENTS) if (!have.has(a.id) && a.test(state, player, land, start)) fresh.push(a.id);
  if (fresh.length > 0) {
    try {
      localStorage.setItem(KEY, JSON.stringify([...have, ...fresh]));
    } catch {
      // Without storage they last for this visit only.
    }
  }
  return fresh;
}

/** Each achievement's medal (public/art/medals/medal-<id>.webp, with - for _). */
export const medalUrl = (id: string) => `${import.meta.env.BASE_URL}art/medals/medal-${id.replace(/_/g, '-')}.webp`;
