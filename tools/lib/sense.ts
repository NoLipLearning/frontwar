// Sense checks: small, fast experiments on one system at a time, each stating which way a sound rule
// must push ("the stronger side loses a smaller share of its planes"). They are not balance targets and
// not history yardsticks: a failing check means a rule behaves in a way no designer would choose, and
// names the rule to look at. `npm run sense` runs them all in seconds; see docs/testing.md.
//
// Each bench builds the smallest situation that answers its question: a pure function (surrender,
// air losses), a hand-made state (war support), or the battle lab (land battles).
import { RULES } from '../../src/game/setup';
import { HOURS_PER_DAY, applyCommand, createInitialState, holders, openWar, stepHour, airBattleLosses, effectWar, surrenderPoint, warSupportOf, warSupportEffect, type GameState, type PeaceRules } from '../../src/sim';
import { newGameState } from '../../src/game/setup';
import { fightMany, findGround, setUpBattle, type LabScenario, type LabSide } from './battle-lab';
import { readJson, type World } from './world';
import { strategyOf } from '../../src/sim/strategy';
import { dailyTraining } from '../../src/sim/formations';
import { dateFromHour } from '../../src/sim/calendar';
import { buildingUpOn } from '../../src/sim/ai';
import { loadGame } from '../../src/sim';
import { stabilityOf } from '../../src/sim/politics';
import { researchPace } from '../../src/sim/research';

export interface SenseResult {
  id: string;
  /** The system the check is about: battles, surrender, war support, air... */
  system: string;
  /** What must be true, in plain words. */
  claim: string;
  holds: boolean;
  /** What was measured, in plain words with the numbers. */
  measured: string;
  /** Where to look when it fails. */
  look: string;
}

interface Check {
  id: string;
  system: string;
  claim: string;
  look: string;
  run: (world: World, runs: number) => { holds: boolean; measured: string };
}

const pct = (x: number) => `${Math.round(x * 100)}%`;

// ------------------------------------------------------------------ land battles (battle lab)

const side = (country: string, formations: Record<string, number>, extra: Partial<LabSide> = {}): LabSide => ({ country, formations, ...extra });
const battle = (id: string, terrain: string, attacker: LabSide, defender: LabSide, extra: Partial<LabScenario> = {}): LabScenario => ({ id, name: id, terrain, attacker, defender, ...extra });


/**
 * A pursuit: attackers break the defenders, then follow them province to province for `days`, attacking
 * again wherever the defenders stop. Returns the defenders' strength left (share of start, dead and
 * surrendered formations count as zero) and how many of them are gone.
 */
export function pursue(world: World, scenario: LabScenario, days: number, seed: number): { left: number; gone: number; of: number } {
  const ground = findGround(world, scenario);
  const { state, attackers, defenders } = setUpBattle(world, scenario, ground, seed);
  const land = world.land;
  const start = defenders.reduce((n, u) => n + u.strengthMilli, 0);
  for (let h = 0; h < days * HOURS_PER_DAY; h++) {
    stepHour(state, [], RULES, land);
    for (const a of attackers) {
      const me = state.units[a.id];
      if (!me || me.path.length > 0) continue;
      // The nearest defender next to this attacker: attack it.
      const next = defenders.map((d) => state.units[d.id]).filter((d) => d && land.neighbours[me.province]!.includes(d.province)).sort((x, y) => x!.province - y!.province)[0];
      if (next) applyCommand(state, { type: 'unit.move', country: me.owner, unit: me.id, path: [next.province] }, RULES, land);
      else {
        // Follow: step towards the defenders' province if it is one step further.
        const far = defenders.map((d) => state.units[d.id]).find((d) => d && d.province !== me.province);
        const via = far ? land.neighbours[me.province]!.find((n) => land.neighbours[n]!.includes(far.province) && land.state[n]) : undefined;
        if (via !== undefined) applyCommand(state, { type: 'unit.move', country: me.owner, unit: me.id, path: [via] }, RULES, land);
      }
    }
  }
  const left = defenders.reduce((n, u) => n + (state.units[u.id]?.strengthMilli ?? 0), 0);
  return { left: left / Math.max(1, start), gone: defenders.filter((u) => !state.units[u.id]).length, of: defenders.length };
}

/**
 * Waves: attackers that outnumber the defenders go in again whenever they have their organisation
 * back (60%), for `days`. Returns whether the defenders' province was taken.
 */
export function waves(world: World, scenario: LabScenario, days: number, seed: number): boolean {
  const ground = findGround(world, scenario);
  const { state, attackers, defenders } = setUpBattle(world, scenario, ground, seed);
  const land = world.land;
  const target = defenders[0]!.province;
  for (let h = 0; h < days * HOURS_PER_DAY; h++) {
    stepHour(state, [], RULES, land);
    if (state.units[defenders[0]!.id] === undefined && defenders.every((d) => !state.units[d.id] || state.units[d.id]!.province !== target)) return true;
    for (const a of attackers) {
      const me = state.units[a.id];
      if (!me || me.path.length > 0 || me.organisationMilli < 600) continue;
      if (me.province === target) return true;
      if (land.neighbours[me.province]!.includes(target)) applyCommand(state, { type: 'unit.move', country: me.owner, unit: me.id, path: [target] }, RULES, land);
    }
  }
  return attackers.some((a) => state.units[a.id]?.province === target);
}

const BATTLE_CHECKS: Check[] = [
  {
    id: 'battle.deep-stack-breaks',
    system: 'land battles',
    claim: 'A deep stack is not a wall: ten armoured formations attacking twenty infantry in one province on open ground take it at least half the time within 30 days, because worn defenders must hold their place on the front until they break.',
    look: 'fillSide in src/sim/land.ts (combat.holdFront: who stands on the front and who waits in reserve), organisation recovery in dailyArmiesWith.',
    run: (world, runs) => {
      const r = fightMany(world, battle('10v20', 'plains', side('DEU', { armour: 10 }), side('FRA', { infantry: 20 })), Math.min(runs, 20));
      return { holds: r.winShare >= 0.5, measured: `attacker won ${pct(r.winShare)}, ${Math.round(r.hours.median)} h median` };
    },
  },
  {
    id: 'battle.superior-wins',
    system: 'land battles',
    claim: 'Four infantry formations attacking two on open ground win at least 70% of the time.',
    look: 'Infantry attack against defence (data/rules/land.json battalions), combat width (terrain.json), stacking.',
    run: (world, runs) => {
      const r = fightMany(world, battle('4v2', 'plains', side('DEU', { infantry: 4 }), side('FRA', { infantry: 2 })), runs);
      return { holds: r.winShare >= 0.7, measured: `attacker won ${pct(r.winShare)}, ${Math.round(r.hours.median)} h median` };
    },
  },
  {
    id: 'battle.numbers-save-time',
    system: 'land battles',
    claim: 'Three to one on open ground is settled within a week, however large the battle: eighteen infantry against six in no more than 170 hours.',
    look: 'combat.baseOrgLossMilli in data/rules/land.json (how fast organisation goes), combat width (terrain.json), combat.collapse.',
    run: (world, runs) => {
      const r = fightMany(world, battle('18v6', 'plains', side('DEU', { infantry: 18 }), side('SUN', { infantry: 6 })), Math.min(runs, 20));
      return { holds: r.hours.median <= 170 && r.winShare >= 0.8, measured: `${Math.round(r.hours.median)} h median, attacker won ${pct(r.winShare)}` };
    },
  },
  {
    id: 'supply.roads-carry-armies',
    system: 'supply',
    claim: 'Laying roads and railways from level 2 to 5 at least doubles the army a state feeds, as the Otto programme doubled the lines through occupied Poland, and it may be done before the land has settled.',
    look: 'supply.baseCapacity and capacityPerInfrastructure in data/rules/land.json, buildings.infrastructure.onUnsettled in data/rules/economy.json.',
    run: (world) => {
      const { baseCapacity, capacityPerInfrastructure } = world.land.rules.supply;
      const feeds = (level: number) => baseCapacity + level * capacityPerInfrastructure;
      const may = RULES.buildings.infrastructure.onUnsettled === true;
      return { holds: feeds(5) >= 2 * feeds(2) && may, measured: `${feeds(2)} formations at level 2, ${feeds(5)} at level 5; ${may ? 'allowed' : 'not allowed'} on unsettled land` };
    },
  },
  {
    id: 'battle.no-cliff',
    system: 'land battles',
    claim: 'Adding one more attacking formation never jumps the win rate from under 15% to over 85%: odds near even stay uncertain.',
    look: 'Battle fortune (combat.fortune), hourly luck (combat.luckMilli), organisation loss scaling in land.ts.',
    run: (world, runs) => {
      const shares: number[] = [];
      for (let n = 1; n <= 5; n++) shares.push(fightMany(world, battle(`${n}v2`, 'plains', side('DEU', { infantry: n }), side('FRA', { infantry: 2 })), runs).winShare);
      let cliff = '';
      for (let i = 1; i < shares.length; i++) if (shares[i - 1]! < 0.15 && shares[i]! > 0.85) cliff = `${i} to ${i + 1} attackers`;
      return { holds: cliff === '', measured: `1 to 5 infantry against 2: ${shares.map(pct).join(', ')}${cliff ? ` (cliff from ${cliff})` : ''}` };
    },
  },
  {
    id: 'battle.loser-bleeds',
    system: 'land battles',
    claim: 'When three formations beat one, the beaten side loses at least 1.5 times the share of strength the winners lose.',
    look: 'Strength loss share of organisation loss (combat.strengthLossShareMilli), retreat loss.',
    run: (world, runs) => {
      const r = fightMany(world, battle('3v1', 'plains', side('DEU', { infantry: 3 }), side('FRA', { infantry: 1 })), runs);
      const ratio = r.defenderLoss.mean / Math.max(0.0001, r.attackerLoss.mean);
      return { holds: ratio >= 1.5, measured: `defender lost ${pct(r.defenderLoss.mean)}, attackers ${pct(r.attackerLoss.mean)} (x${ratio.toFixed(1)})` };
    },
  },
  {
    id: 'battle.beaten-army-hurts',
    system: 'land battles',
    claim: 'Armour that breaks a lone infantry formation leaves it with under 75% of its strength: a beaten army is badly hurt, not just pushed back.',
    look: 'Retreat loss (combat.retreat), rout (combat.rout, off when absent), surrender of broken formations (refugeFor in land.ts).',
    run: (world, runs) => {
      const r = fightMany(world, battle('arm2v1', 'plains', side('DEU', { armour: 2 }), side('FRA', { infantry: 1 })), runs);
      return { holds: r.defenderLoss.mean >= 0.25, measured: `defender lost ${pct(r.defenderLoss.mean)} of its strength; attacker won ${pct(r.winShare)}` };
    },
  },
  {
    id: 'battle.pursuit-destroys',
    system: 'land battles',
    claim: 'Three armoured formations that break two infantry and chase them for 6 days leave them with under half their strength, or destroy one.',
    look: 'Attackers march in during the battle (combat.advanceInBattleMilli, hourlyMovement in land.ts), rout (combat.rout: a formation broken again before it rallies surrenders; off when absent), retreat losses (combat.retreat), refugeFor in land.ts.',
    run: (world, runs) => {
      const sc = battle('chase', 'plains', side('DEU', { armour: 3 }), side('FRA', { infantry: 2 }));
      const n = Math.max(4, Math.floor(runs / 5));
      let left = 0, gone = 0;
      for (let i = 0; i < n; i++) { const r = pursue(world, sc, 6, i + 1); left += r.left; gone += r.gone; }
      left /= n;
      return { holds: left < 0.5 || gone >= n, measured: `after 6 days the infantry kept ${pct(left)} of their strength; ${gone} of ${n * 2} formations destroyed across ${n} chases` };
    },
  },
  {
    id: 'battle.waves-break-a-line',
    system: 'land battles',
    claim: 'Twelve infantry that keep attacking six dug-in infantry on open ground in waves take the province within 30 days in at least half the tries: numbers tell over time.',
    look: 'Loss curve (combat.lossCurve), organisation recovery only after 24 h out of battle (orgRecoveryDailyMilli), combat width (terrain.json), stacking.',
    run: (world, runs) => {
      const sc = battle('waves', 'plains', side('DEU', { infantry: 12 }), side('FRA', { infantry: 6 }));
      const n = Math.max(4, Math.floor(runs / 5));
      let taken = 0;
      for (let i = 0; i < n; i++) if (waves(world, sc, 30, i + 1)) taken++;
      return { holds: taken * 2 >= n, measured: `took the province in ${taken} of ${n} tries` };
    },
  },
  {
    id: 'battle.forts-count-in-mountains',
    system: 'land battles',
    claim: 'Level-3 forts in mountains make a contested defence clearly harder than no forts (the attackers win at least 10 points less often, or take at least 30% longer). Contested: 4 infantry against 1, which the attackers usually win in mountains without forts; at 6 against 1 nothing a defender has can hold, nor should it.',
    look: 'The cap on defence bonuses (combat.maxBonusMilli), which can swallow forts on top of terrain.',
    run: (world, runs) => {
      const att = side('DEU', { infantry: 4 }), def = side('FRA', { infantry: 1 });
      const open = fightMany(world, battle('m0', 'mountain', att, def, { forts: 0 }), runs);
      const forts = fightMany(world, battle('m3', 'mountain', att, def, { forts: 3 }), runs);
      const holds = open.winShare - forts.winShare >= 0.1 || forts.hours.mean >= open.hours.mean * 1.3;
      return { holds, measured: `no forts: attacker won ${pct(open.winShare)} in ${Math.round(open.hours.mean)} h; forts 3: ${pct(forts.winShare)} in ${Math.round(forts.hours.mean)} h` };
    },
  },
  {
    id: 'battle.better-kit-wins',
    system: 'land battles',
    claim: 'Equipment counts: the same formations with one generation newer kit (infantry_kit_2 for infantry, medium_tank_2 for armour) do clearly better in the mirror match than with the older kit, on plains with no river and no forts. Chosen near the tipping point (3 infantry against 2; 2 armour against 5), where a win is not certain either way. Threshold: the average margin of the newer kit (the battle lab score, -1 to 1, of how a battle went for the attackers) is at least 0.08 better than that of the older kit, in both cases. Measured 0.14 and 0.11 with 20 runs; the win rate alone is a cliff (3 v 2 infantry goes from 10% to 95% with one more formation), so the margin shows the edge better.',
    look: 'Research bonuses (`land.<type>.attack` / `defence` in data/rules/research.json), `researched` in src/sim/land.ts, combat.maxBonusMilli, the loss curve (combat.lossCurve).',
    run: (world, runs) => {
      const n = Math.min(runs, 20);
      const parts: string[] = [];
      let holds = true;
      for (const [kind, tech, na, nd] of [['infantry', 'infantry_kit_2', 3, 2], ['armour', 'medium_tank_2', 2, 5]] as const) {
        const att = (c: string, techs: string[]): LabSide => side(c, { [kind]: na }, { techs });
        const def = (c: string, techs: string[]): LabSide => side(c, { [kind]: nd }, { techs });
        const newAttacks = fightMany(world, battle(`${kind}-new-att`, 'plains', att('DEU', [tech]), def('FRA', [])), n);
        const oldAttacks = fightMany(world, battle(`${kind}-old-att`, 'plains', att('DEU', []), def('FRA', [tech])), n);
        const even = fightMany(world, battle(`${kind}-even`, 'plains', att('DEU', []), def('FRA', [])), n);
        // First-hour numbers: the attackers' base attack and the defenders' base defence, as the battle uses them.
        const base = (r: typeof newAttacks, who: 'attackers' | 'defenders') => r.opening?.[who].lines[0]?.base ?? 0;
        const gain = (a: number, b: number) => (b > 0 ? `+${Math.round(((a - b) * 100) / b)}%` : 'n/a');
        if (newAttacks.margin - oldAttacks.margin < 0.08) holds = false;
        parts.push(`${kind} ${na} v ${nd}: new kit attacking won ${pct(newAttacks.winShare)} (${Math.round(newAttacks.hours.median)} h, margin ${newAttacks.margin.toFixed(2)}), old kit attacking won ${pct(oldAttacks.winShare)} (${Math.round(oldAttacks.hours.median)} h, margin ${oldAttacks.margin.toFixed(2)}), same kit both sides ${pct(even.winShare)}; attack ${base(oldAttacks, 'attackers')} old, ${base(newAttacks, 'attackers')} new (${gain(base(newAttacks, 'attackers'), base(oldAttacks, 'attackers'))}); defence ${base(newAttacks, 'defenders')} old, ${base(oldAttacks, 'defenders')} new (${gain(base(oldAttacks, 'defenders'), base(newAttacks, 'defenders'))})`);
      }
      return { holds, measured: parts.join('; ') };
    },
  },
];

// ------------------------------------------------------------------ surrender (pure function)

const peaceOf = (world: World): PeaceRules => {
  if (!world.land.peace) throw new Error('no peace rules');
  return world.land.peace;
};

/** The smallest share of worth lost (whole percent) at which a country gives up, or 101 if it never does. */
export function surrenderShare(rules: PeaceRules, supportMilli: number, capitalLost: boolean): number {
  // War support as the game would show it after the losses (politics.json warSupport.lostGroundMilli).
  const perLost = RULES.politics?.warSupport.lostGroundMilli ?? 0;
  for (let pctLost = 0; pctLost <= 100; pctLost++) {
    const support = Math.max(0, supportMilli - Math.floor((pctLost * 10 * perLost) / 1000));
    const p = surrenderPoint(rules, { lostShareMilli: pctLost * 10, capitalLost, collaborator: false, warSupportMilli: support, inCivilWar: false, lineModifierMilli: 0 });
    if (p.pressureMilli >= p.limitMilli) return pctLost;
  }
  return 101;
}

const SURRENDER_CHECKS: Check[] = [
  {
    id: 'surrender.will-matters',
    system: 'surrender',
    claim: 'A people with little will to fight (30% war support) gives up after losing at least 10 points less land than one with much (90%).',
    look: 'surrender.byWarSupport and surrender.weariness in data/rules/peace.json, warSupport.lostGroundMilli in politics.json: weariness that takes as much will as land lost wipes out the difference will makes.',
    run: (world) => {
      const low = surrenderShare(peaceOf(world), 300, false), high = surrenderShare(peaceOf(world), 900, false);
      return { holds: high - low >= 10, measured: `gives up at ${low}% of its worth lost with 30% war support, ${high}% with 90%` };
    },
  },
  {
    id: 'surrender.capital-not-everything',
    system: 'surrender',
    claim: 'Losing the capital moves the surrender point by at most 25 points of land: one province should not decide a war on its own.',
    look: 'The capital is counted in three places: its worth (capitalWeight), surrender.capitalLostMilli and surrender.weariness.capitalMilli.',
    run: (world) => {
      const rows = [400, 700, 1000].map((s) => ({ s, without: surrenderShare(peaceOf(world), s, false), with: surrenderShare(peaceOf(world), s, true) }));
      const worst = Math.max(...rows.map((r) => r.without - r.with));
      return { holds: worst <= 25, measured: rows.map((r) => `war support ${r.s / 10}%: ${r.without}% without the capital, ${r.with}% with it lost`).join('; ') };
    },
  },
  {
    id: 'surrender.no-cliff',
    system: 'surrender',
    claim: 'Surrender is not a cliff: a country that has lost a large share of its land is already weakened before it gives up (its formations recover organisation more slowly and its armies get less command). Its army still goes when it surrenders, as in the genre.',
    look: 'warSupportOf (lostGround part) and warSupportEffect in src/sim/politics.ts (effects.warSupport in data/rules/politics.json); capitulate in src/sim/peace.ts.',
    run: (world) => {
      const rules = RULES.politics;
      if (!rules) return { holds: false, measured: 'no politics rules' };
      const state = warWith(world);
      const before = warSupportEffect(state, rules, 'FRA', 'orgRecoveryMilli');
      const provinces = Object.keys(world.land.state).map(Number).filter((p) => state.states[world.land.state[p] ?? '']?.owner === 'FRA').sort((a, b) => a - b);
      for (const p of provinces.slice(0, Math.floor(provinces.length * 0.5))) state.control[p] = 'DEU';
      for (let h = 0; h < HOURS_PER_DAY; h++) stepHour(state, [], RULES, world.land);
      const after = warSupportEffect(state, rules, 'FRA', 'orgRecoveryMilli');
      const command = warSupportEffect(state, rules, 'FRA', 'commandMilli');
      const holds = after < before && after < 0;
      return { holds, measured: `France's organisation recovery ${before >= 0 ? '+' : ''}${before / 10}% untouched, ${after >= 0 ? '+' : ''}${after / 10}% with half its provinces held (command ${command >= 0 ? '+' : ''}${command / 10}%)` };
    },
  },
];

// ------------------------------------------------------------------ war support (hand-made state)

function warWith(world: World): GameState {
  const state = newGameState(world.scenario, 1);
  effectWar(state, RULES, 'DEU', 'FRA', false);
  return state;
}

const MANPOWER_CHECKS: Check[] = [
  {
    id: 'manpower.losses-deplete',
    system: 'manpower',
    claim: 'At war, men killed or taken do not come forward again: a country that has lost a third of its recruitable men gets clearly fewer new men a month than one that has lost none.',
    look: 'fall in src/sim/land.ts (CountryState.fallen, counted at every loss of strength), the war call-up in dailyTraining (src/sim/formations.ts), yearlyPopulation (population.ts) takes the year\'s fallen out of the people.',
    run: (world) => {
      const gain = (fallenShare: number) => {
        // The 1939 start (France's conscription law of 1939), at war with Germany.
        const state = loadGame((readJson('public/scenario/1939.json') as { save: string }).save);
        if (!state.wars.includes('DEU|FRA')) effectWar(state, RULES, 'DEU', 'FRA', false);
        while (dateFromHour(state.hour).day !== 1) state.hour += HOURS_PER_DAY;
        const c = state.countries.FRA!;
        c.fallen = Math.floor((c.recruitable * fallenShare) / 1000);
        const before = c.manpower;
        dailyTraining(state, world.land, ['FRA']);
        return c.manpower - before;
      };
      const none = gain(0), third = gain(333);
      const holds = third * 10 < none * 9;
      return { holds, measured: `France at war gains ${none.toLocaleString('en')} men on the 1st of the month with no losses, ${third.toLocaleString('en')} after losing a third of its recruitable men` };
    },
  },
];

const WAR_SUPPORT_CHECKS: Check[] = [
  {
    id: 'warsupport.losses-wear',
    system: 'war support',
    claim: 'A country at war with 30% of its provinces held by the enemy has lower war support than the same country untouched, and the tooltip names the cause.',
    look: 'warSupportOf in src/sim/politics.ts (lostGround part, warSupport.lostGroundMilli), PoliticsState.lostShareMilli written daily by dailyPeace (peace.ts).',
    run: (world) => {
      const rules = RULES.politics;
      if (!rules) return { holds: false, measured: 'no politics rules' };
      const state = warWith(world);
      const before = warSupportOf(state, rules, 'FRA').totalMilli;
      const provinces = Object.keys(world.land.state).map(Number).filter((p) => state.states[world.land.state[p] ?? '']?.owner === 'FRA').sort((a, b) => a - b);
      for (const p of provinces.slice(0, Math.floor(provinces.length * 0.3))) state.control[p] = 'DEU';
      // A day passes: the daily count of land lost (dailyPeace) feeds tomorrow's war support.
      for (let h = 0; h < HOURS_PER_DAY; h++) stepHour(state, [], RULES, world.land);
      const after = warSupportOf(state, rules, 'FRA');
      const holds = after.totalMilli < before;
      return { holds, measured: `France's war support ${before / 10}% untouched, ${after.totalMilli / 10}% with 30% of its provinces held (parts: ${after.parts.map((x) => `${x.key} ${x.milli / 10}`).join(', ')})` };
    },
  },
];

// ------------------------------------------------------------------ air battles (pure function)

const AIR_CHECKS: Check[] = [
  {
    id: 'air.stronger-loses-less',
    system: 'air war',
    claim: 'In an air battle of 1,000 planes against 200 of the same kind, the bigger side loses a smaller share of its planes than the smaller side.',
    look: 'airBattleLosses in src/sim/air.ts: losses come from the enemy\'s attack only, then a ceiling of maxDailyLossMilli.',
    run: (world) => {
      const rules = world.land.air;
      if (!rules) return { holds: false, measured: 'no air rules' };
      const big = { planes: 1000, airAttack: 1000 * 20 }, small = { planes: 200, airAttack: 200 * 20 };
      const bigLoss = airBattleLosses(rules, big, small), smallLoss = airBattleLosses(rules, small, big);
      return { holds: bigLoss / big.planes < smallLoss / small.planes, measured: `1,000 planes lose ${bigLoss} (${((bigLoss / 10)).toFixed(1)}%), 200 planes lose ${smallLoss} (${((smallLoss * 100) / 200).toFixed(1)}%) a day` };
    },
  },
  {
    id: 'air.outnumbered-suffers',
    system: 'air war',
    claim: 'Ten planes facing 2,000 lose a larger share than 2,000 facing 2,000.',
    look: 'airBattleLosses: the ceiling per battle (maxDailyLossMilli) binds both alike.',
    run: (world) => {
      const rules = world.land.air;
      if (!rules) return { holds: false, measured: 'no air rules' };
      const few = { planes: 10, airAttack: 200 }, many = { planes: 2000, airAttack: 40000 };
      const fewLoss = airBattleLosses(rules, few, many), evenLoss = airBattleLosses(rules, many, many);
      return { holds: fewLoss / few.planes > evenLoss / many.planes, measured: `10 against 2,000 lose ${fewLoss} (${(fewLoss * 10).toFixed(0)}%); 2,000 against 2,000 lose ${evenLoss} (${((evenLoss * 100) / 2000).toFixed(1)}%)` };
    },
  },
];

// ------------------------------------------------------------------ the world map and the 1939 start

/** Sea crossings that must stay water: provinces on either side that must not be neighbours on land. */
const STRAITS: { name: string; a: number[]; b: number[] }[] = [
  { name: 'Gibraltar (Spain to Morocco)', a: [1141, 1142], b: [1725, 1729] },
  { name: 'Bosporus and Dardanelles (Thrace to Anatolia)', a: [3216, 3217], b: [3210, 3242] },
];
const GREAT_POWERS = ['DEU', 'FRA', 'GBR', 'ITA', 'JPN', 'SUN', 'USA'];
let start1939: GameState | undefined;
const kept1939 = () => (start1939 ??= loadGame((readJson('public/scenario/1939.json') as { save: string }).save));

const WORLD_CHECKS: Check[] = [
  {
    id: 'map.neighbours-both-ways',
    system: 'world map',
    claim: 'Every land link goes both ways: if A touches B, B touches A.',
    look: 'tools/build-map.mjs (neighbours), public/map/world.json.',
    run: (world) => {
      const n = world.land.neighbours;
      let bad = 0;
      for (let p = 0; p < n.length; p++) for (const q of n[p] ?? []) if (!(n[q] ?? []).includes(p)) bad++;
      return { holds: bad === 0, measured: `${bad} one-way links` };
    },
  },
  {
    id: 'map.straits-are-crossings',
    system: 'world map',
    claim: 'Gibraltar and the Turkish Straits are strait crossings: armies may walk across, slowly and against a great-river attack penalty, never as if over open land.',
    look: 'data/map/strait-crossings.json (applied by tools/lib/straits.mjs from tools/build-map.mjs, or node tools/apply-straits.mjs on the shipped map).',
    run: (world) => {
      const open: string[] = [];
      for (const s of STRAITS) for (const p of s.a) for (const q of s.b) {
        const i = world.land.neighbours[p]?.indexOf(q) ?? -1;
        if (i >= 0 && (world.land.river[p]?.[i] ?? 0) < 2) open.push(`${s.name} ${p}-${q}`);
      }
      return { holds: open.length === 0, measured: open.length === 0 ? 'every land link across them is a great-river crossing' : `open land link across ${open.join('; ')}` };
    },
  },
  {
    id: 'start1939.rival-borders-manned',
    system: '1939 start',
    claim: "In the 1939 start a great power at peace and not gathering for a campaign that shares a land border with a strong rival has formations near that border: at least half of the rival watch it wants (rivalWatchMilli of the rival's formations), not its army piled in the capital.",
    look: 'planBorderWatchOrders in src/sim/ai.ts (habits rivalWatchMilli, rivalWatchAttitude in data/ai/default.json), campaign buildUp in data/ai/campaigns.json; rebuild with npm run build-1939.',
    run: (world) => {
      const state = kept1939();
      const land = world.land;
      const held = (p: number) => state.control[p] ?? state.states[land.state[p] ?? '']?.owner ?? '';
      const short: string[] = [], fine: string[] = [];
      const today = Math.floor(state.hour / HOURS_PER_DAY);
      for (const c of GREAT_POWERS) {
        // At war, or gathering for a campaign, the wartime planner owns the armies (not checked here).
        if (state.wars.some((w) => w.split('|').includes(c))) continue;
        if ((RULES.strategy?.campaigns?.countries[c] ?? []).some((k) => buildingUpOn(k, today))) continue;
        const strategy = strategyOf(RULES.strategy!, c);
        const watch = strategy.habits?.rivalWatchMilli ?? 0;
        const bar = strategy.habits?.rivalWatchAttitude ?? -50;
        for (const r of Object.keys(strategy.attitudes ?? {}).sort()) {
          if ((strategy.attitudes[r] ?? 0) > bar || !state.countries[r]) continue;
          // Within two provinces of the rival's ground, where the two touch.
          const hops = new Int8Array(land.neighbours.length).fill(-1);
          let ring: number[] = [];
          for (let p = 1; p < land.neighbours.length; p++) if (held(p) === r) { hops[p] = 0; ring.push(p); }
          let touches = false;
          for (const p of ring) if (land.neighbours[p]!.some((n) => held(n) === c)) touches = true;
          if (!touches) continue;
          for (let d = 1; d <= 2; d++) { const next: number[] = []; for (const p of ring) for (const n of land.neighbours[p]!) if (hops[n] === -1) { hops[n] = d; next.push(n); } ring = next; }
          let near = 0, theirs = 0;
          for (const u of Object.values(state.units)) { if (u.owner === c && hops[u.province]! > 0) near++; if (u.owner === r) theirs++; }
          const want = Math.ceil((theirs * watch) / 1000);
          (near * 2 >= want ? fine : short).push(`${c} facing ${r} ${near} (wants ${want})`);
        }
      }
      return { holds: short.length === 0, measured: short.length === 0 ? `near their rivals' borders: ${fine.join(', ') || 'no great power touches a strong rival'}` : `too few near a rival's border: ${short.join(', ')}` };
    },
  },
];

const START_CHECKS: Check[] = [
  {
    id: 'start1936.weaknesses-bite',
    system: 'starting Conditions',
    claim: 'On 1 January 1936 the great powers carry the weaknesses of their day, and each one is felt through the real rules: France is less stable, the United States can call up fewer men, China researches slower. Germany starts with none.',
    look: 'start in data/agendas/index.json (applyStartingConditions in src/sim/agenda.ts, run by newGameState), the new modifiers in src/sim/conditions.ts, read by stabilityOf (politics.ts), researchPace (research.ts) and refreshRecruitable (tick.ts).',
    run: (world) => {
      const rules = RULES.politics, research = RULES.research;
      if (!rules || !research) return { holds: false, measured: 'no politics or research rules' };
      const make = (clear: boolean) => {
        const state = newGameState(world.scenario, 1);
        if (clear) for (const id in state.agendas) state.agendas[id]!.conditions = [];
        // The call-up is counted again every 30 days.
        for (let h = 0; h < 31 * HOURS_PER_DAY; h++) stepHour(state, [], RULES, world.land);
        return state;
      };
      const on = make(false), off = make(true);
      const tech = research.techs.find((t) => t.year <= 1936)!;
      const stab = (s: GameState) => stabilityOf(s, rules, 'FRA').totalMilli;
      const men = (s: GameState) => s.countries.USA!.recruitable;
      const pace = (s: GameState) => researchPace(s, research, 'CHN', tech).dailyMilli;
      const deu = on.agendas.DEU?.conditions.length ?? 0;
      const holds = stab(on) < stab(off) && men(on) < men(off) && pace(on) < pace(off) && deu === 0;
      return {
        holds,
        measured: `France stability ${stab(on) / 10}% (without: ${stab(off) / 10}%); US men to call up ${men(on).toLocaleString('en')} (without: ${men(off).toLocaleString('en')}); China research ${pace(on)} a day (without: ${pace(off)}); Germany's starting Conditions: ${deu}`,
      };
    },
  },
];

// ------------------------------------------------------------------ destroying beaten armies (hand-made states on the real map)

/** A game on the real map with only the formations asked for, no forts, and `a` at war with `d`. */
export function handMade(world: World, a: string, d: string, units: { owner: string; formation: string; province: number }[]): GameState {
  const states = world.scenario.states.map((s) => { const { forts: _forts, ...rest } = s as typeof s & { forts?: number }; return rest; });
  const state = createInitialState({ seed: 1, countries: world.scenario.countries, states, units });
  openWar(state, a, d);
  return state;
}

const run = (state: GameState, world: World, hours: number) => { for (let h = 0; h < hours; h++) stepHour(state, [], RULES, world.land); };
const owner = (world: World, p: number) => world.scenario.states.find((s) => s.id === world.land.state[p])?.owner;
const capitalOf = (world: World, country: string) => (world.scenario.countries.find((c) => c.id === country) as { capital?: number }).capital!;

/** An inland French province, away from the capital, on open ground. */
export function inlandProvince(world: World): number {
  const { land } = world;
  const paris = capitalOf(world, 'FRA');
  for (let p = 1; p < land.terrain.length; p++) {
    const around = land.neighbours[p] ?? [];
    if (owner(world, p) !== 'FRA' || p === paris || land.terrain[p] !== 'plains' || land.seaOf[p]! > 0 || around.length < 3) continue;
    if (around.every((n) => n !== paris && owner(world, n) === 'FRA') && land.provincesOfState[land.state[p]!]!.some((q) => q !== p && !around.includes(q))) return p;
  }
  throw new Error('no inland French province');
}

/**
 * Four French infantry ringed by German-held ground `rings` provinces deep, nothing else happening.
 * Returns how many are left after `days`.
 */
export function ringed(world: World, rings: number, days: number): { left: number; of: number; strengthMilli: number } {
  const { land } = world;
  const pocket = inlandProvince(world);
  const state = handMade(world, 'DEU', 'FRA', Array.from({ length: 4 }, () => ({ owner: 'FRA', formation: 'infantry', province: pocket })));
  const paris = capitalOf(world, 'FRA');
  const seen = new Set([pocket]);
  let ring = [pocket];
  for (let r = 0; r < rings; r++) {
    const next: number[] = [];
    for (const p of ring) for (const n of land.neighbours[p]!) if (!seen.has(n) && n !== paris) { seen.add(n); next.push(n); if (land.state[n]) state.control[n] = 'DEU'; }
    ring = next;
  }
  run(state, world, days * HOURS_PER_DAY);
  const units = Object.values(state.units);
  return { left: units.length, of: 4, strengthMilli: Math.round(units.reduce((n, u) => n + u.strengthMilli, 0) / Math.max(1, units.length)) };
}

/**
 * A tired French formation attacked by three German armoured formations. Every neighbouring province is
 * German-held except one, which German infantry are marching into. Returns whether the formation is
 * destroyed within two days, and where it went if not.
 */
export function noWayBack(world: World): { destroyed: boolean; fellBackTo: number } {
  const { land } = world;
  const at = inlandProvince(world);
  const [from, open, ...rest] = land.neighbours[at]!;
  const beyond = land.neighbours[open!]!.find((n) => n !== at && n !== from && land.state[n])!;
  const state = handMade(world, 'DEU', 'FRA', [
    { owner: 'FRA', formation: 'infantry', province: at },
    ...Array.from({ length: 3 }, () => ({ owner: 'DEU', formation: 'armour', province: from! })),
    { owner: 'DEU', formation: 'infantry', province: beyond },
  ]);
  for (const n of [from!, beyond, ...rest]) state.control[n] = 'DEU';
  const units = Object.values(state.units);
  const prey = units.find((u) => u.owner === 'FRA')!;
  prey.organisationMilli = 50;
  for (const u of units) {
    if (u.owner !== 'DEU') continue;
    const to = u.formation === 'armour' ? at : open!;
    const r = applyCommand(state, { type: 'unit.move', country: 'DEU', unit: u.id, path: [to] }, RULES, land);
    if (!r.ok) throw new Error(`could not order the march: ${r.reason}`);
  }
  for (let h = 0; h < 2 * HOURS_PER_DAY; h++) {
    stepHour(state, [], RULES, land);
    const now = state.units[prey.id];
    if (!now) return { destroyed: true, fellBackTo: 0 };
    if (now.province !== at) return { destroyed: false, fellBackTo: now.province };
  }
  return { destroyed: false, fellBackTo: at };
}

/**
 * Germany against a Polish line with every province on the border held by four infantry except one.
 * Four armoured formations of an executing army stand before the gap. Returns how many provinces
 * into Polish ground each of them is after `days` (0: still on the German side).
 */
export function throughTheGap(world: World, days: number): { depths: number[]; gap: number; deepest: number } {
  const { land } = world;
  const start = handMade(world, 'DEU', 'POL', []);
  const held = holders(start, land);
  // Provinces into Poland, counted from German ground.
  const depth = new Map<number, number>();
  let ring: number[] = [];
  for (let p = 1; p < land.terrain.length; p++) if (held[p] === 'DEU') { depth.set(p, 0); ring.push(p); }
  for (let d = 1; ring.length > 0; d++) {
    const next: number[] = [];
    for (const p of ring) for (const n of land.neighbours[p]!) if (!depth.has(n) && held[n] === 'POL') { depth.set(n, d); next.push(n); }
    ring = next;
  }
  const line = [...depth.keys()].filter((p) => depth.get(p) === 1).sort((a, b) => a - b);
  // The army's objective lies as far from any German ground as Poland goes, so the offensive is not over
  // within the week; the gap is the open ground on the line with the longest way to it behind the line.
  const far = [...depth.keys()].sort((a, b) => depth.get(b)! - depth.get(a)! || a - b)[0]!;
  const toFar = (from: number) => {
    let frontier = [from];
    const seen = new Set(frontier);
    for (let d = 0; frontier.length > 0; d++) {
      if (frontier.includes(far)) return d;
      const next: number[] = [];
      for (const p of frontier) for (const n of land.neighbours[p]!) if (!seen.has(n) && (depth.get(n) ?? 0) > 1) { seen.add(n); next.push(n); }
      frontier = next;
    }
    return -1;
  };
  const gap = line.filter((p) => land.terrain[p] === 'plains' && toFar(p) > 0).sort((a, b) => toFar(b) - toFar(a) || a - b)[0]!;
  const post = land.neighbours[gap]!.filter((n) => held[n] === 'DEU').sort((a, b) => a - b)[0]!;
  const state = handMade(world, 'DEU', 'POL', [
    ...Array.from({ length: 4 }, () => ({ owner: 'DEU', formation: 'armour', province: post })),
    ...line.filter((p) => p !== gap).flatMap((p) => Array.from({ length: 4 }, () => ({ owner: 'POL', formation: 'infantry', province: p }))),
  ]);
  const armour = Object.values(state.units).filter((u) => u.owner === 'DEU').map((u) => u.id);
  const order = (command: Parameters<typeof applyCommand>[1]) => { const r = applyCommand(state, command, RULES, land); if (!r.ok) throw new Error(`${command.type}: ${r.reason}`); };
  order({ type: 'army.create', country: 'DEU', units: armour });
  const army = Object.keys(state.armies)[0]!;
  order({ type: 'army.front', country: 'DEU', army, enemy: 'POL', sector: [] });
  order({ type: 'army.arrow', country: 'DEU', army, target: far, style: 'broad' });
  order({ type: 'army.execute', country: 'DEU', army, on: true });
  run(state, world, days * HOURS_PER_DAY);
  return { depths: armour.map((id) => depth.get(state.units[id]?.province ?? 0) ?? 0), gap, deepest: depth.get(far)! };
}

const DESTRUCTION_CHECKS: Check[] = [
  {
    id: 'destroy.pocket',
    system: 'destroying armies',
    claim: 'Four infantry formations ringed by enemy-held ground, one province deep or three, and so cut off from supply, are destroyed or surrender within 14 days.',
    look: 'findPockets and dailyArmiesWith in src/sim/land.ts (supply.pocket in data/rules/land.json). A pocket is only looked for in a state whose supply line has a link.',
    run: (world) => {
      const near = ringed(world, 1, 14), wide = ringed(world, 3, 14);
      const text = (r: typeof near) => (r.left === 0 ? 'all gone' : `${r.left} of ${r.of} left at ${r.strengthMilli / 10}% strength`);
      return { holds: near.left === 0 && wide.left === 0, measured: `after 14 days, ringed one province deep: ${text(near)}; three deep: ${text(wide)}` };
    },
  },
  {
    id: 'destroy.no-way-back',
    system: 'destroying armies',
    claim: 'A broken formation whose every way out is enemy-held or being entered is destroyed.',
    look: 'refugeFor and marchedInto in src/sim/land.ts (combat.retreat.depth).',
    run: (world) => {
      const r = noWayBack(world);
      return { holds: r.destroyed, measured: r.destroyed ? 'destroyed' : `survived, in province ${r.fellBackTo}` };
    },
  },
  {
    id: 'destroy.exploitation',
    system: 'destroying armies',
    claim: 'Four armoured formations of an executing army, through a one-province gap in a line, are 3 or more provinces into empty enemy ground within a week.',
    look: 'driveOn and the exploitation pass of runOperations in src/sim/operations.ts (operations.exploit), the halt in hourlyMovement (land.ts).',
    run: (world) => {
      const r = throughTheGap(world, 7);
      return { holds: r.depths.every((d) => d >= 3), measured: `after 7 days the armour is ${r.depths.join(', ')} provinces into Poland (gap at province ${r.gap}, objective ${r.deepest} provinces in)` };
    },
  },
];

export const CHECKS: Check[] = [...START_CHECKS, ...BATTLE_CHECKS, ...DESTRUCTION_CHECKS, ...SURRENDER_CHECKS, ...WAR_SUPPORT_CHECKS, ...MANPOWER_CHECKS, ...AIR_CHECKS, ...WORLD_CHECKS];

/** Runs every check (or those whose id or system starts with one of `only`). */
export function runSense(world: World, runs: number, only: string[] = []): SenseResult[] {
  const pick = CHECKS.filter((c) => only.length === 0 || only.some((o) => c.id.startsWith(o) || c.system.startsWith(o)));
  return pick.map((c) => {
    try {
      const r = c.run(world, runs);
      return { id: c.id, system: c.system, claim: c.claim, look: c.look, ...r };
    } catch (e) {
      return { id: c.id, system: c.system, claim: c.claim, look: c.look, holds: false, measured: `the check itself failed: ${(e as Error).message}` };
    }
  });
}

