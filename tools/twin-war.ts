// Two equal made-up countries at war on a made-up map: does the engine move armies, hold a front and fight?
//   npm run twin                                (four seeds, 180 days)
//   npm run twin -- --seeds 8 --days 365 --west 1500   (the west half as strong again)
//   npm run twin -- --save path.save --sides DEU,SUN --days 40   (the same yardsticks on a saved world)
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { RULES } from '../src/game/setup';
import { GameSession, loadGame, sortedIds } from '../src/sim';
import { checkSets, applySets } from './lib/knobs';
import { describe, twinWar, watchWar } from './lib/twin-war';
import { Args, loadWorld } from './lib/world';

export async function main(argv: string[]): Promise<number> {
  const args = new Args(argv);
  const sets = argv.flatMap((a, i) => (a === '--set' ? [argv[i + 1]!] : []));
  const world = loadWorld();
  checkSets(world, sets);
  applySets(world, sets);
  const days = args.whole('days', 180), save = args.text('save', '');
  const seeds = save ? [args.whole('seed', 1)] : Array.from({ length: args.whole('seeds', 4) }, (_, i) => i + args.whole('seed', 1));
  for (const seed of seeds) {
    let session: GameSession, land = world.land, sides: string[];
    if (save) {
      const file = readFileSync(save);
      const state = loadGame((save.endsWith('.gz') ? gunzipSync(file) : file).toString());
      state.rngState = (state.rngState ^ Math.imul(seed, 0x9e3779b1)) >>> 0;
      session = new GameSession(state, RULES, land);
      session.aiCountries = sortedIds(state.countries);
      sides = args.text('sides', 'DEU,SUN').split(',');
    } else {
      ({ session, land } = twinWar(world, { seed, westMilli: args.whole('west', 1000), infantry: args.whole('infantry', 80), armour: args.whole('armour', 8, 0), infrastructure: args.whole('infrastructure', 3), ground: args.flag('plains') ? 'plains' : 'mixed' }));
      sides = ['AAA', 'BBB'];
    }
    const { figures, rounds, msPerDay } = watchWar(session, land, sides, days);
    const n = Math.max(1, rounds.units ?? 1);
    console.log(`seed ${seed}, ${days} days, ${Math.round(msPerDay)} ms a day\n  ${describe(figures)}\n  attacking armies' formations each round: ${Object.keys(rounds).filter((k) => k !== 'units').map((k) => `${k} ${Math.round((100 * rounds[k]!) / n)}%`).join(', ')}`);
  }
  return 0;
}
