// The battle lab's results as text: one table of all battles, the sense checks, and for each
// battle the strengths of the first hour with their causes.
import { percent } from './numbers';
import { sideText, type LabResult, type LabScenario } from './battle-lab';

export interface LabBook {
  battles: (LabScenario & { expect?: { winner?: 'attacker' | 'defender'; contested?: boolean }; harderThan?: string; easierThan?: string })[];
}

export interface SenseCheck {
  id: string;
  text: string;
  holds: boolean;
}

const signed = (n: number) => `${n >= 0 ? '+' : ''}${Math.round(n * 100)}%`;

/** Sense checks: the winner a battle must have, and battles that must be harder or easier than another. */
export function senseChecks(book: LabBook, results: ReadonlyArray<LabResult>): SenseCheck[] {
  const by = new Map(results.map((r) => [r.scenario.id, r]));
  const checks: SenseCheck[] = [];
  for (const b of book.battles) {
    const r = by.get(b.id);
    if (!r) continue;
    if (b.expect?.winner) {
      const share = b.expect.winner === 'attacker' ? r.winShare : r.defenderWins / Math.max(1, r.runs.length || r.attackerWins + r.defenderWins + r.draws);
      checks.push({ id: b.id, text: `"${b.name}": the ${b.expect.winner}s should usually win (they won ${percent(share)})`, holds: share > 0.5 });
    }
    if (b.expect?.contested) {
      // An even match must be decided by the dice: neither side wins nearly every time.
      checks.push({ id: b.id, text: `"${b.name}": either side should be able to win (attackers won ${percent(r.winShare)})`, holds: r.winShare >= 0.15 && r.winShare <= 0.85 });
    }
    for (const [other, harder] of [[b.harderThan, true], [b.easierThan, false]] as const) {
      const base = other ? by.get(other) : undefined;
      if (!other || !base) continue;
      // A hair's breadth either way is the dice, not the rule.
      const holds = harder ? r.margin <= base.margin + 0.005 : r.margin >= base.margin - 0.005;
      checks.push({ id: b.id, text: `"${b.name}" should be ${harder ? 'harder' : 'easier'} for the attackers than "${base.scenario.name}" (margin ${signed(r.margin)} against ${signed(base.margin)})`, holds });
    }
  }
  return checks;
}

const groundText = (s: LabScenario) =>
  [s.terrain, s.river === 1 ? 'across a river' : s.river === 2 ? 'across a great river' : '', s.forts ? `forts ${s.forts}` : '', s.weather && s.weather !== 'clear' ? s.weather : '', s.dugInDays ? `dug in ${s.dugInDays} days` : '', (s.attackFrom ?? 1) > 1 ? `from ${s.attackFrom} sides` : ''].filter(Boolean).join(', ');

const sideNote = (side: LabScenario['attacker']) =>
  [sideText(side), side.strengthPercent !== undefined ? `${side.strengthPercent}% strength` : '', side.experiencePercent ? `${side.experiencePercent}% experience` : '', side.techYear ? `${side.techYear} weapons` : ''].filter(Boolean).join(', ');

export function battleTable(results: ReadonlyArray<LabResult>): string[] {
  const lines = ['| Battle | Attackers | Defenders | Ground | Attackers win | Margin | Hours (most runs) | Attackers lose | Defenders lose | Men lost (att / def) |', '|---|---|---|---|---|---|---|---|---|---|'];
  for (const r of results) {
    const n = r.attackerWins + r.defenderWins + r.draws;
    lines.push(`| ${r.scenario.name} | ${sideNote(r.scenario.attacker)} | ${sideNote(r.scenario.defender)} | ${groundText(r.scenario)} | ${percent(r.winShare)} (${percent(r.winRange.low)} to ${percent(r.winRange.high)}, ${n} runs${r.draws > 0 ? `, ${r.draws} drawn` : ''}) | ${signed(r.margin)} | ${Math.round(r.hours.median)} (${Math.round(r.hours.p10)} to ${Math.round(r.hours.p90)}) | ${percent(r.attackerLoss.mean, 1)} | ${percent(r.defenderLoss.mean, 1)} | ${Math.round(r.attackerMen).toLocaleString('en-GB')} / ${Math.round(r.defenderMen).toLocaleString('en-GB')} |`);
  }
  return lines;
}

/** Why the first hour goes as it does: each side's strength and what the ground, supply and the plan did to it. */
export function openingLines(r: LabResult): string[] {
  const b = r.opening;
  if (!b) return ['No battle began: the attackers could not reach the defenders.'];
  const part = (milli: number, what: string) => (milli === 0 ? '' : `${what} ${milli > 0 ? '+' : ''}${Math.round(milli / 10)}%`);
  const side = (name: string, s: typeof b.attackers) => {
    // Formations with the same story are told once.
    const groups = new Map<string, number>();
    for (const line of s.lines) {
      const causes = [part(line.terrainMilli, 'ground'), part(line.riverMilli, 'river'), part(line.seaMilli, 'from the sea'), part(line.fortMilli, 'forts'), part(line.digMilli, 'dug in'), part(line.stackMilli, 'crowding'), part(line.conditionMilli, 'Conditions'), part(line.planMilli, 'general, plan and experience'), line.supplyMilli < 1000 ? `supply ${Math.round(line.supplyMilli / 10)}%` : '', part(-line.capMilli, 'cap')].filter(Boolean);
      const story = `starts at ${line.base}${causes.length > 0 ? `, then ${causes.join(', ')}` : ', nothing changes it'}, and fights at ${line.power}`;
      groups.set(story, (groups.get(story) ?? 0) + 1);
    }
    const stories = [...groups].map(([story, n]) => `${n} formation(s): each ${story}`).join('; ');
    return `- ${name}: strength **${s.power}** from ${s.engaged.length} formation(s) at the front${s.reserve.length > 0 ? ` (${s.reserve.length} waiting in reserve)` : ''}. ${stories}. Armour cuts its losses by ${Math.round(s.armourMilli / 10)}%. It loses ${(s.orgLossMilli / 10).toFixed(1)}% organisation an hour before the dice.`;
  };
  return [`Ground width ${b.width}${b.attackWidth !== b.width ? ` (${b.attackWidth} for the attackers, flanking from ${b.flankProvinces + 1} sides)` : ''}.`, side('Attackers', b.attackers), side('Defenders', b.defenders)];
}

export function battleCsvRows(results: ReadonlyArray<LabResult>): Record<string, string | number>[] {
  return results.map((r) => ({
    id: r.scenario.id,
    name: r.scenario.name,
    attackers: sideNote(r.scenario.attacker),
    defenders: sideNote(r.scenario.defender),
    ground: groundText(r.scenario),
    runs: r.attackerWins + r.defenderWins + r.draws,
    attackerWins: r.attackerWins,
    defenderWins: r.defenderWins,
    draws: r.draws,
    attackerWinPercent: Math.round(r.winShare * 1000) / 10,
    winLowPercent: Math.round(r.winRange.low * 1000) / 10,
    winHighPercent: Math.round(r.winRange.high * 1000) / 10,
    marginPercent: Math.round(r.margin * 1000) / 10,
    hoursMedian: Math.round(r.hours.median),
    hoursP10: Math.round(r.hours.p10),
    hoursP90: Math.round(r.hours.p90),
    attackerLossPercent: Math.round(r.attackerLoss.mean * 1000) / 10,
    defenderLossPercent: Math.round(r.defenderLoss.mean * 1000) / 10,
    attackerMenLost: Math.round(r.attackerMen),
    defenderMenLost: Math.round(r.defenderMen),
    attackerStrength: r.opening?.attackers.power ?? 0,
    defenderStrength: r.opening?.defenders.power ?? 0,
  }));
}
