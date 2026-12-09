import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SIM_DIR = join(__dirname, '..', 'src', 'sim');

function simFiles(): string[] {
  return readdirSync(SIM_DIR, { recursive: true })
    .map(String)
    .filter((f) => f.endsWith('.ts'))
    .map((f) => join(SIM_DIR, f));
}

/** These rules come from CLAUDE.md. They keep saves, replays and multiplayer working. */
describe('simulation architecture rules', () => {
  it('imports nothing from outside src/sim', () => {
    for (const file of simFiles()) {
      const source = readFileSync(file, 'utf8');
      const imports = [...source.matchAll(/from\s+['"]([^'"]+)['"]/g)].map((m) => m[1]!);
      for (const target of imports) {
        expect(target.startsWith('./'), `${file} imports ${target}`).toBe(true);
      }
    }
  });

  it('uses no randomness, clocks or machine-dependent maths', () => {
    const banned = [/Math\.random/, /Date\.now/, /new Date/, /performance\.now/, /Math\.(sin|cos|tan|sqrt|pow|exp|log)\b/];
    for (const file of simFiles()) {
      const source = readFileSync(file, 'utf8');
      for (const pattern of banned) {
        expect(pattern.test(source), `${file} uses ${pattern}`).toBe(false);
      }
    }
  });

  it('never touches the browser', () => {
    for (const file of simFiles()) {
      const source = readFileSync(file, 'utf8');
      expect(/\b(window|document|localStorage|navigator)\./.test(source), file).toBe(false);
    }
  });
});
