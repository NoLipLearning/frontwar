import type { PoliticalEvent } from '../sim';

/**
 * One person taking the lead of several countries on one day (a king and his dominions) is one line, told of the first by `rank`.
 * A country that joins several of one leader's wars on one day is one line of news, naming every enemy.
 */
export function mergeNews(events: readonly PoliticalEvent[], rank: (country: string) => number = () => 0): PoliticalEvent[] {
  const out: PoliticalEvent[] = [];
  const seen = new Map<string, number>();
  for (const e of events) {
    if (e.kind === 'leader' && e.detail) {
      const key = `leader|${e.day}|${e.detail}`;
      const at = seen.get(key);
      if (at === undefined) { seen.set(key, out.length); out.push(e); }
      else if (rank(e.a) < rank(out[at]!.a)) out[at] = e;
      continue;
    }
    if (e.kind !== 'joinedWar') { out.push(e); continue; }
    const key = `${e.day}|${e.a}|${e.b}`;
    const at = seen.get(key);
    if (at === undefined) { seen.set(key, out.length); out.push(e); continue; }
    const enemies = [...new Set([...out[at]!.detail.split(','), e.detail])].filter(Boolean);
    out[at] = { ...out[at]!, detail: enemies.join(',') };
  }
  return out;
}
