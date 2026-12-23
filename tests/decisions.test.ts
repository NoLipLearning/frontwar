import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DIARY_CODES } from '../src/sim';
import { loadWorld } from '../tools/lib/world';
import { loadDecisionRules, playDecisionGame } from '../tools/lib/decisions';

// The decision scorecard (tools/lib/decisions.ts) reads the computer's diary; the diary's codes must
// all have words, and the scorecard must judge a short war the way it went.
describe('the decision scorecard', () => {
  it('knows every diary code the simulation writes', () => {
    for (const file of readdirSync('src/sim').filter((f) => f.endsWith('.ts'))) {
      const text = readFileSync(`src/sim/${file}`, 'utf8');
      for (const m of text.matchAll(/note\([^;]*?'((?:plan|army|off|exec|battle|pocket|refill|line)\.[\w.]+)'/g)) expect(DIARY_CODES[m[1]!], `${file}: ${m[1]}`).toBeDefined();
    }
  });

  it('has a sound data file', () => {
    const r = loadDecisionRules();
    expect(r.majors.length).toBeGreaterThan(5);
    for (const w of r.mainEffort.windows) expect(w.from <= w.to, `${w.country}-${w.enemy}`).toBe(true);
    for (const w of r.wars.list) expect(w.from <= w.to, `${w.attacker}-${w.defender}`).toBe(true);
  });

  it('scores the opening of the war in Poland', () => {
    const game = playDecisionGame(loadWorld(), { seed: 1, start: '1939', until: '1939-09-25' });
    const v = game.result.values;
    // Germany's war on Poland began in its window, and the main effort was on Poland.
    expect(v['dec.DEU.warOnTime.POL']).toBe(1);
    expect(v['dec.DEU.borderDayOne.POL.value']).toBeGreaterThan(0);
    expect(v['dec.DEU.mainEffort.POL.1939']).toBe(1);
    expect(v['dec.mainEffort.threshold']).toBe(loadDecisionRules().mainEffort.minMilli);
    expect(game.markdown).toContain('Army at the border on day one');
  }, 120000);
});
