// Shows the value a rule number really has, and for the computer's strategy, the value each country
// actually uses and whether it comes from the default or the country's own file.
//
//   npm run knob -- offensive.oddsMilli                  (a path below a strategy: every country)
//   npm run knob -- rules.combat.fortune                  (any rule path: its value)
//   npm run knob -- land.rules.stacking
//   npm run knob -- --check --set rules.x.y=3             (check settings without playing anything)
import { RULES } from '../src/game/setup';
import { checkSets, effectiveStrategy, valueAt } from './lib/knobs';
import { loadWorld } from './lib/world';

export async function main(args: string[]): Promise<number> {
  const world = loadWorld();
  const sets = args.flatMap((a, i) => (a === '--set' ? [args[i + 1]!] : []));
  if (sets.length > 0) checkSets(world, sets);
  const paths = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--set');
  for (const path of paths) {
    const parts = path.split('.');
    if (parts[0] === 'rules' || parts[0] === 'land') {
      const root = parts[0] === 'rules' ? RULES : world.land;
      const v = valueAt(root, parts.slice(1));
      console.log(`${path} = ${v === undefined ? '(absent: this rule is off or does not exist)' : JSON.stringify(v, null, 2)}`);
      continue;
    }
    const sub = parts[0] === 'strategy' ? parts.slice(1) : parts;
    const rows = effectiveStrategy(sub);
    console.log(`strategy ${sub.join('.')}: the value each country plays with`);
    const base = rows[0]?.value;
    for (const r of rows) console.log(`  ${r.country.padEnd(8)} ${JSON.stringify(r.value) ?? '(absent)'}${r.from === 'own' && r.country !== 'default' ? `  <- own file${JSON.stringify(r.value) === JSON.stringify(base) ? ' (same as default)' : ''}` : ''}`);
    const own = rows.filter((r) => r.from === 'own' && r.country !== 'default').length;
    if (own > 0) console.log(`  ${own} countries set their own value, so changing only the default does nothing for them; use --set rules.strategy.*.${sub.join('.')}=…`);
  }
  return 0;
}
