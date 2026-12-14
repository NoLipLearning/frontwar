import { describe, expect, it } from 'vitest';
import { simulate, currentDefaults } from '../tools/lib/lab-engine';
import { LAND_RULES } from '../src/game/setup';

// The offline lab (npm run lab:pack): its settings must change a rule for one game only, and its battle test must run.
describe('offline lab engine', () => {
  const battle = { terrain: 'plains', forts: 0, river: 0, attacker: 'armour', defender: 'infantry', attackers: 2, defenders: 3, runs: 4 };
  it('fights battles and adds up', () => {
    const r = simulate({ mode: 'battle', seed: 1, battle });
    expect(r.wins + r.draws + r.losses).toBe(4);
  });
  it('puts every setting back after a game that changed it', () => {
    const before = (LAND_RULES as unknown as { combat: { fortDefencePerLevelMilli: number } }).combat.fortDefencePerLevelMilli;
    simulate({ mode: 'battle', seed: 1, values: { forts: before + 77 }, battle });
    expect((LAND_RULES as unknown as { combat: { fortDefencePerLevelMilli: number } }).combat.fortDefencePerLevelMilli).toBe(before + 77);
    simulate({ mode: 'battle', seed: 1, battle });
    expect((LAND_RULES as unknown as { combat: { fortDefencePerLevelMilli: number } }).combat.fortDefencePerLevelMilli).toBe(before);
  });
  it('reports the game\'s own numbers as defaults', () => {
    const d = currentDefaults();
    expect(d.forts).toBeGreaterThan(0);
    expect(d.odds).toBeGreaterThan(0);
  });
});
