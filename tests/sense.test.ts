import { describe, expect, it } from 'vitest';
import { applySets } from '../tools/lib/knobs';
import { pursue, runSense } from '../tools/lib/sense';
import { loadWorld } from '../tools/lib/world';
import type { LabScenario } from '../tools/lib/battle-lab';

// npm run sense and the loud --set: a check must run and report, a wrong setting must fail loudly,
// and the pursuit rule must let attackers catch a beaten army.
const world = loadWorld();
const chase: LabScenario = {
  id: 'chase', name: 'chase', terrain: 'plains',
  attacker: { country: 'DEU', formations: { armour: 3 } },
  defender: { country: 'FRA', formations: { infantry: 2 } },
};

describe('sense checks', () => {
  it('runs a check and says what it measured', () => {
    const [r] = runSense(world, 4, ['air.stronger-loses-less']);
    expect(r).toBeDefined();
    expect(r!.measured.length).toBeGreaterThan(0);
  });

  it('attackers that keep advancing during the battle catch the beaten army', () => {
    const combat = world.land.rules.combat as { advanceInBattleMilli?: number };
    const kept = combat.advanceInBattleMilli;
    expect(kept).toBeGreaterThan(0);
    try {
      const on = pursue(world, chase, 6, 1);
      combat.advanceInBattleMilli = undefined;
      const off = pursue(world, chase, 6, 1);
      // With the rule the infantry are caught and lose more than without it.
      expect(on.left).toBeLessThan(off.left);
      expect(on.left).toBeLessThan(0.5);
    } finally {
      combat.advanceInBattleMilli = kept;
    }
  });
});

describe('loud settings', () => {
  it('refuses a path the rules do not have, and a change of type', () => {
    expect(() => applySets(world, ['land.rules.combat.noSuchRule=5'])).toThrow();
    expect(() => applySets(world, ['land.rules.combat.luckMilli="high"'])).toThrow();
  });

  it('prints the old and new value of a setting', () => {
    const combat = world.land.rules.combat as { luckMilli: number };
    const kept = combat.luckMilli;
    try {
      const r = applySets(world, [`land.rules.combat.luckMilli=${kept + 1}`]);
      expect(r.changes).toEqual([{ path: 'land.rules.combat.luckMilli', before: kept, after: kept + 1 }]);
    } finally {
      combat.luckMilli = kept;
    }
  });
});
