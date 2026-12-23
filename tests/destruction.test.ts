import { describe, expect, it } from 'vitest';
import { RULES } from '../src/game/setup';
import { applyCommand, holders, openWar, planOperations, runOperations, sideGround, stepHour, supplyLineOf, supplyTable, targetHopsOf, type Aggression, type Command, type GameState } from '../src/sim';
import type { CampaignBook } from '../src/sim/ai';
import { handMade, inlandProvince, noWayBack, ringed, throughTheGap } from '../tools/lib/sense';
import { loadWorld } from '../tools/lib/world';

// Beaten armies can be destroyed: each rule with it and without it (an absent rule is the old behaviour).
const world = loadWorld();
const land = world.land;
const combat = land.rules.combat;
const ops = land.rules.operations!;
const supply = land.rules.supply;

/** Runs `what` with a rule changed, and puts it back. */
function withRule<T extends object, K extends keyof T, R>(rules: T, key: K, value: T[K] | undefined, what: () => R): R {
  const kept = rules[key];
  rules[key] = value as T[K];
  try {
    return what();
  } finally {
    rules[key] = kept;
  }
}

const owner = (p: number) => world.scenario.states.find((s) => s.id === land.state[p])?.owner;
const capital = (c: string) => (world.scenario.countries.find((x) => x.id === c) as { capital?: number }).capital!;
const order = (state: GameState, command: Command) => {
  const r = applyCommand(state, command, RULES, land);
  if (!r.ok) throw new Error(`${command.type}: ${r.reason}`);
};

/** A German and a French province side by side, no river between. */
const border = () => {
  for (let p = 1; p < land.terrain.length; p++) {
    if (owner(p) !== 'DEU') continue;
    const i = land.neighbours[p]!.findIndex((n, k) => owner(n) === 'FRA' && land.river[p]![k] === 0);
    if (i >= 0) return { german: p, french: land.neighbours[p]![i]! };
  }
  throw new Error('no German-French border');
};

/** An army of the given formations, executing an offensive on `enemy` towards `target`. */
function offensive(state: GameState, country: string, units: string[], enemy: string, target: number, aggression: Aggression = 'balanced') {
  order(state, { type: 'army.create', country, units });
  const army = Object.keys(state.armies)[0]!;
  order(state, { type: 'army.front', country, army, enemy, sector: [] });
  order(state, { type: 'army.arrow', country, army, target, style: 'broad' });
  order(state, { type: 'army.aggression', country, army, aggression });
  order(state, { type: 'army.execute', country, army, on: true });
}

const orders = (state: GameState) => {
  state.hour = Math.ceil(state.hour / ops.executeEveryHours) * ops.executeEveryHours;
  runOperations(state, land);
};

/** How many German formations one round of orders sends from a border province at the French one. */
function attackers(armour: number, infantry: number, defenders: number): number {
  const { german, french } = border();
  const state = handMade(world, 'DEU', 'FRA', [
    ...Array.from({ length: armour }, () => ({ owner: 'DEU', formation: 'armour', province: german })),
    ...Array.from({ length: infantry }, () => ({ owner: 'DEU', formation: 'infantry', province: german })),
    ...Array.from({ length: defenders }, () => ({ owner: 'FRA', formation: 'infantry', province: french })),
  ]);
  const units = Object.values(state.units).filter((u) => u.owner === 'DEU').map((u) => u.id);
  offensive(state, 'DEU', units, 'FRA', capital('FRA'));
  orders(state);
  return units.filter((id) => state.units[id]!.path[0] === french).length;
}

/** A French formation at half strength and nearly broken, attacked by armour, with its ground behind it open. */
function caught(): number | undefined {
  const at = inlandProvince(world);
  const from = land.neighbours[at]![0]!;
  const state = handMade(world, 'DEU', 'FRA', [
    { owner: 'FRA', formation: 'infantry', province: at },
    ...Array.from({ length: 3 }, () => ({ owner: 'DEU', formation: 'armour', province: from })),
  ]);
  state.control[from] = 'DEU';
  const prey = Object.values(state.units).find((u) => u.owner === 'FRA')!;
  prey.strengthMilli = 500;
  prey.organisationMilli = 50;
  for (const u of Object.values(state.units)) if (u.owner === 'DEU') order(state, { type: 'unit.move', country: 'DEU', unit: u.id, path: [at] });
  for (let h = 0; h < 48; h++) {
    stepHour(state, [], RULES, land);
    const now = state.units[prey.id];
    if (!now || now.province !== at) return now?.strengthMilli;
  }
  throw new Error('the defender never broke');
}

describe('no way back (combat.retreat.depth)', () => {
  it('destroys a broken formation with every way out held or being entered', () => {
    expect(noWayBack(world).destroyed).toBe(true);
  });

  it('without the rule it slips out through the province being entered', () => {
    const { depth: _depth, ...old } = combat.retreat!;
    expect(withRule(combat, 'retreat', old, () => noWayBack(world)).destroyed).toBe(false);
  });
});

describe('overrun (combat.retreat.caughtLossMilli)', () => {
  it('a weakened formation run down by armour is lost', () => {
    expect(caught()).toBeUndefined();
  });

  it('survives when being caught costs no more than any retreat, and loses nothing without retreat rules', () => {
    const retreat = combat.retreat!;
    const mild = withRule(combat, 'retreat', { ...retreat, caughtLossMilli: retreat.lossMilli }, caught);
    expect(mild).toBeGreaterThanOrEqual(retreat.surrenderBelowMilli);
    expect(withRule(combat, 'retreat', undefined, caught)).toBeGreaterThan(mild!);
  });
});

describe('driving on (operations.exploit)', () => {
  it('takes armour through a gap three provinces in within five days; without it they are behind', () => {
    const on = throughTheGap(world, 5).depths;
    const off = withRule(ops, 'exploit', undefined, () => throughTheGap(world, 5)).depths;
    expect(Math.min(...on)).toBeGreaterThanOrEqual(3);
    expect(Math.max(...off)).toBeLessThan(3);
  });
});

describe('cutting off (operations.encircle)', () => {
  // A German province in French hands behind the front: farther from the target than the ground beside it.
  const behind = () => {
    const paris = capital('FRA');
    const hops = targetHopsOf(land, paris, ops.targetSearchDepth);
    for (let p = 1; p < land.terrain.length; p++) {
      const around = land.neighbours[p] ?? [];
      if (owner(p) !== 'DEU' || around.length < 3 || !around.every((n) => owner(n) === 'DEU')) continue;
      const post = around.find((n) => hops[n]! >= 0 && hops[n]! < hops[p]!);
      if (post !== undefined) return { pocket: p, post, paris };
    }
    throw new Error('no such province');
  };
  const turnsBack = () => {
    const { pocket, post, paris } = behind();
    const state = handMade(world, 'DEU', 'FRA', [
      ...Array.from({ length: 4 }, () => ({ owner: 'DEU', formation: 'armour', province: post })),
      { owner: 'FRA', formation: 'infantry', province: pocket },
    ]);
    state.control[pocket] = 'FRA';
    const units = Object.values(state.units).filter((u) => u.owner === 'DEU').map((u) => u.id);
    offensive(state, 'DEU', units, 'FRA', paris, 'bold');
    orders(state);
    return units.some((id) => state.units[id]!.path[0] === pocket);
  };

  it('turns back to clear a pocket; without the rule it only attacks towards its target', () => {
    expect(turnsBack()).toBe(true);
    expect(withRule(ops, 'encircle', undefined, turnsBack)).toBe(false);
  });
});

describe('honest odds (operations.forecastOdds, deepAttackMilli)', () => {
  it('attacks with tanks the old estimate held back', () => {
    expect(attackers(2, 3, 3)).toBeGreaterThan(0);
    expect(withRule(ops, 'forecastOdds', undefined, () => attackers(2, 3, 3))).toBe(0);
  });

  it('puts in more than fight at once when that gives better odds', () => {
    const deep = attackers(3, 6, 4);
    const shallow = withRule(ops, 'deepAttackMilli', undefined, () => attackers(3, 6, 4));
    expect(shallow).toBe(combat.stacking!.freeFormations);
    expect(deep).toBeGreaterThan(shallow);
  });
});

describe('pockets on a friend\'s ground (supply.pocket.friends)', () => {
  // A French formation ringed by Germany but for one British province, itself ringed.
  const cut = () => {
    const at = inlandProvince(world);
    const state = handMade(world, 'DEU', 'FRA', [{ owner: 'FRA', formation: 'infantry', province: at }]);
    const [gate, ...rest] = land.neighbours[at]!;
    for (const n of [...rest, ...land.neighbours[gate!]!]) if (n !== at) state.control[n] = 'DEU';
    state.control[gate!] = 'GBR';
    state.diplomacy.access = { 'FRA>GBR': 1 };
    const line = supplyLineOf(supplyTable(state, land), land, Object.values(state.units)[0]!)!;
    return { pocket: !!line.pocket, fed: sideGround(state, land, 'FRA', holders(state, land))[gate!] };
  };

  it('is a pocket when the friend is cut off too; without the rule it is not', () => {
    expect(cut()).toEqual({ pocket: true, fed: 0 });
    const { friends: _friends, ...old } = supply.pocket!;
    expect(withRule(supply, 'pocket', old, cut).pocket).toBe(false);
  });

  it('starves a ringed stack to nothing, and only wears it down without the pocket rule', () => {
    expect(ringed(world, 1, 14).left).toBe(0);
    expect(withRule(supply, 'pocket', undefined, () => ringed(world, 1, 14)).left).toBe(4);
  });
});

describe('the expeditionary cap (expeditionMilli)', () => {
  const book: CampaignBook = { buildUpMilli: 1000, list: [{ id: 'europe', enemies: ['DEU'], forward: ['FRA'], expeditionMilli: 250 }] };
  /** How many of Britain's 24 formations in France are in armies with a front after planning. */
  const abroad = (conquest: boolean) => {
    const { german, french } = border();
    const state = handMade(world, 'DEU', 'GBR', [
      ...Array.from({ length: 24 }, () => ({ owner: 'GBR', formation: 'infantry', province: french })),
      ...Array.from({ length: 12 }, () => ({ owner: 'DEU', formation: 'infantry', province: german })),
    ]);
    openWar(state, 'DEU', 'FRA');
    state.diplomacy.access = { 'GBR>FRA': 1 };
    if (conquest) state.control[german] = 'GBR';
    for (let i = 0; i < 30; i++) for (const c of planOperations(state, land, 'GBR', undefined, undefined, undefined, book)) applyCommand(state, c, RULES, land);
    return Object.values(state.armies).filter((a) => a.owner === 'GBR' && a.plan === 'front').reduce((n, a) => n + a.units.length, 0);
  };

  it('holds after a province is taken abroad', () => {
    const before = abroad(false);
    expect(before).toBeGreaterThan(0);
    expect(before).toBeLessThan(24);
    expect(abroad(true)).toBe(before);
  });
});
