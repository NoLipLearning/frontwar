import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { savingForConscription, strategyOf } from '../src/sim';
import { RULES, newGameState, type Scenario } from '../src/game/setup';
import { STRATEGIES } from '../src/game/strategyBook';

const scenario = JSON.parse(readFileSync('public/scenario/1936.json', 'utf8')) as Scenario;
const politics = RULES.politics!;

describe('saving Mandate for a harsher conscription law', () => {
  it('is a German habit only, and only at war with a thin pool', () => {
    expect(strategyOf(STRATEGIES, 'DEU').habits?.levySavingMilli).toBeGreaterThan(0);
    expect(strategyOf(STRATEGIES, 'FRA').habits?.levySavingMilli ?? 0).toBe(0);
    const state = newGameState(scenario, 1);
    const own = state.countries.DEU!;
    own.recruitable = 3_000_000;
    own.manpower = 100_000;
    // At peace nothing is saved.
    expect(savingForConscription(state, politics, 'DEU', 100)).toBe(false);
    state.wars.push('DEU|POL');
    // At war with a thin pool, with a law still to pass, it saves; with a full pool it does not.
    expect(savingForConscription(state, politics, 'DEU', 100)).toBe(true);
    own.manpower = 2_000_000;
    expect(savingForConscription(state, politics, 'DEU', 100)).toBe(false);
    own.manpower = 100_000;
    // A country without the habit never saves.
    expect(savingForConscription(state, politics, 'DEU', undefined)).toBe(false);
  });
});
