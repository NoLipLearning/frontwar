import { HOURS_PER_DAY, dayFromText } from './calendar';
import { planWay } from './shipping';
import type { Command } from './commands';
import { workshopTotals } from './economy';
import { ownsLand } from './effects';
import {
  LAW_GROUPS,
  advisorRule,
  alliesToCall,
  areAllied,
  atWarAtAll,
  canDeclareWar,
  enemiesOf,
  factionOf,
  guarantees,
  hasWarGoal,
  isAtWar,
  isJustifying,
  justifyDays,
  lawAllowed,
  neutral,
  overlordOf,
  stabilityOf,
  validatePoliticsCommand,
  warSides,
  type DiplomacyAiRules,
  type Offer,
  type PoliticsCommand,
  type PoliticsRules,
} from './politics';
import { MILLI, sortedIds, type CountryId, type GameState } from './state';
import { conflictById, conflictsOf, leaderOf, otherSide, sideOf } from './wars';
import { note, noting } from './diary';
import { isPlayer } from './options';
import { earnedOpinion, opinionOf } from './relations';
import { bestFreeWar, freeWarScores } from './freeplay';
import type { LandData } from './land';
import { treatyBreakWait, underTreaty, wouldSignTreaty } from './treaties';

/**
 * The computer's politics and diplomacy. Like the army AI it only produces commands, the same
 * ones a player gives. It acts once a month (laws, advisors, guarantees, factions, war goals)
 * and answers faction offers every day.
 */

function affinity(ai: DiplomacyAiRules, a: string, b: string): number {
  return ai.affinityMilli[a]?.[b] ?? 0;
}

/** What the computer adds to its liking for `other` from opinion it has earned (relations.ts), in affinity thousandths. */
function earned(state: GameState, rules: PoliticsRules, country: CountryId, other: CountryId): number {
  const weight = rules.ai?.opinionWeightMilli ?? 0;
  if (!rules.relations || weight === 0) return 0;
  return Math.trunc((earnedOpinion(state, rules.relations, country, other) * weight) / MILLI);
}

function leansTo(ai: DiplomacyAiRules, country: CountryId, other: CountryId): boolean {
  return ai.leanings[country]?.includes(other) ?? false;
}

/** Someone is preparing war on the country, or already has a war goal on it. */
export function isThreatened(state: GameState, country: CountryId): boolean {
  for (const id in state.politics) {
    if (id === country) continue;
    if (hasWarGoal(state, id, country) || isJustifying(state, id, country)) return true;
  }
  return false;
}

function valid(state: GameState, rules: PoliticsRules, command: PoliticsCommand): boolean {
  return validatePoliticsCommand(state, rules, command).ok;
}

/** Formations each country has on the map: the computer's rough measure of strength. */
function armySizes(state: GameState): Record<CountryId, number> {
  const out: Record<CountryId, number> = {};
  for (const id in state.units) {
    const owner = state.units[id]!.owner;
    out[owner] = (out[owner] ?? 0) + 1;
  }
  return out;
}

/** Would the country say yes to joining this faction (or let this applicant in, when it leads)? */
export function wouldJoin(state: GameState, rules: PoliticsRules, country: CountryId, leader: CountryId): boolean {
  const ai = rules.ai;
  const me = state.politics[country];
  const them = state.politics[leader];
  if (!ai || !me || !them) return false;
  if (isolated(state, ai, country) || heldOut(state, ai, country, leader)) return false;
  const need = ai.joinMinAlarmMilli[me.ideology] ?? 0;
  if (state.diplomacy.alarmMilli < need && !atWarAtAll(state, country)) return false;
  if (leansTo(ai, country, leader)) return true;
  const a = affinity(ai, me.ideology, them.ideology) + earned(state, rules, country, leader);
  if (a >= ai.acceptFactionAffinityMilli) return true;
  return (isThreatened(state, country) || atWarAtAll(state, country)) && a >= ai.threatenedAcceptAffinityMilli;
}

const isFree = (state: GameState) => state.options?.computer === 'free';

/**
 * Joining a faction puts a country into its leader's wars at once. In Historical play a country
 * kept out of a war by a call-to-arms date does not join a faction whose leader is fighting it:
 * Japan, Hungary and Bulgaria signed with Germany without going to war with Britain.
 */
function heldOut(state: GameState, ai: DiplomacyAiRules, country: CountryId, leader: CountryId): boolean {
  const call = ai.callToArms;
  if (!call || isFree(state)) return false;
  const day = Math.floor(state.hour / HOURS_PER_DAY);
  for (const conflict of conflictsOf(state, leader)) {
    if (conflict.limited) continue;
    const side = sideOf(conflict, leader);
    if (!side || sideOf(conflict, country)) continue;
    const foe = leaderOf(conflict, otherSide(side));
    for (const wait of [call.notBefore[country], call.notBefore[`${country}>${foe}`]]) if (wait !== undefined && day < dayFromText(wait)) return true;
  }
  return false;
}

function isolated(state: GameState, ai: DiplomacyAiRules, country: CountryId): boolean {
  if (neutral(state, country)) return true;
  if (isFree(state)) return false;
  const until = ai.commitmentsNotBefore[country];
  return until !== undefined && Math.floor(state.hour / HOURS_PER_DAY) < dayFromText(until);
}

function wouldAdmit(state: GameState, rules: PoliticsRules, leader: CountryId, applicant: CountryId): boolean {
  const ai = rules.ai;
  const me = state.politics[leader];
  const them = state.politics[applicant];
  if (!ai || !me || !them) return false;
  if (heldOut(state, ai, applicant, leader)) return false;
  // Already fighting the same enemies: welcome.
  const theirEnemies = enemiesOf(state, applicant);
  if (theirEnemies.length > 0 && theirEnemies.every((e) => isAtWar(state, leader, e))) return true;
  // Otherwise only a like-minded country, and only once the world is tense enough for this government.
  if (state.diplomacy.alarmMilli < (ai.joinMinAlarmMilli[me.ideology] ?? 0)) return false;
  if (affinity(ai, me.ideology, them.ideology) + earned(state, rules, leader, applicant) < ai.acceptFactionAffinityMilli) return false;
  // No being dragged into an applicant's war with a large power or a faction that is not already ours.
  const workshops = workshopTotals(state);
  for (const enemy of enemiesOf(state, applicant)) {
    if (isAtWar(state, leader, enemy)) continue;
    if ((workshops[enemy] ?? 0) >= ai.factionMinWorkshops || factionOf(state, enemy)) return false;
  }
  return true;
}

/**
 * Would the country join a war it is called to? It weighs its government against the caller's,
 * faction ties and leanings, the world's Alarm and whether the side it would join is strong enough.
 * Isolated countries and those with a "not before" date (for any war, or against one enemy) refuse until then.
 */
export function wouldAnswerCall(state: GameState, rules: PoliticsRules, country: CountryId, offer: Offer): boolean {
  const ai = rules.ai;
  const call = ai?.callToArms;
  const me = state.politics[country];
  const them = state.politics[offer.from];
  const conflict = conflictById(state, offer.war ?? -1);
  if (!ai || !call || !me || !them || !conflict || !offer.side) return false;
  if (isolated(state, ai, country)) return false;
  const day = Math.floor(state.hour / HOURS_PER_DAY);
  const foe = leaderOf(conflict, otherSide(offer.side));
  // "DEU>CHN" keeps a country out of one enemy's war only (Germany never fought China before December 1941).
  for (const wait of [call.notBefore[country], call.notBefore[`${country}>${foe}`]]) if (!isFree(state) && wait !== undefined && day < dayFromText(wait)) return false;
  // Already fighting that enemy: of course.
  if (isAtWar(state, country, foe)) return true;
  if (state.diplomacy.alarmMilli < (ai.joinMinAlarmMilli[me.ideology] ?? 0)) return false;
  let score = affinity(ai, me.ideology, them.ideology) + earned(state, rules, country, offer.from);
  const f = factionOf(state, country);
  if (f && f.members.includes(offer.from)) score += f.leader === offer.from ? call.factionLeaderBonusMilli : call.factionMemberBonusMilli;
  if (leansTo(ai, country, offer.from)) score += call.leaningBonusMilli;
  // A promise given: a guarantor already at war elsewhere is asked rather than bound, and keeps its word, as Britain and France did for Poland.
  if (guarantees(state, country, offer.from)) score += call.guarantorBonusMilli ?? 0;
  if (score < call.acceptMilli) return false;
  const armies = armySizes(state);
  const without = conflict[offer.side].reduce((n, c) => n + (armies[c] ?? 0), 0);
  const ours = without + (armies[country] ?? 0);
  const theirs = conflict[otherSide(offer.side)].reduce((n, c) => n + (armies[c] ?? 0), 0);
  // An attacker that is already far stronger does not need help, as Italy did not in Albania.
  if (offer.side === 'attackers' && call.unneededRatioMilli && without * MILLI >= theirs * call.unneededRatioMilli) return false;
  return ours * MILLI >= theirs * call.minSideRatioMilli;
}

/** Why a country will not have a person's faction or application, for the news: it keeps out of factions, the world is still too calm, or it thinks too little of them. */
export type JoinDoubt = 'aloof' | 'calm' | 'opinion';
function joinDoubt(state: GameState, rules: PoliticsRules, country: CountryId, offer: Offer): JoinDoubt | undefined {
  const ai = rules.ai;
  const me = state.politics[country];
  if (!ai || !me || offer.kind === 'callToArms') return undefined;
  if (offer.kind === 'invite' && isolated(state, ai, country)) return 'aloof';
  return state.diplomacy.alarmMilli < (ai.joinMinAlarmMilli[me.ideology] ?? 0) ? 'calm' : 'opinion';
}

/** Answers to the faction offers and calls to arms waiting for this country. Cheap: run daily. */
export function planOfferAnswers(state: GameState, rules: PoliticsRules, country: CountryId): Command[] {
  const out: Command[] = [];
  const mine: Offer[] = state.diplomacy.offers.filter((o) => o.to === country);
  for (const offer of mine) {
    const faction = state.diplomacy.factions[offer.faction];
    let accept = false;
    if (offer.kind === 'callToArms') accept = wouldAnswerCall(state, rules, country, offer);
    else if (faction) accept = offer.kind === 'invite' ? wouldJoin(state, rules, country, faction.leader) : wouldAdmit(state, rules, country, offer.from);
    const why = !accept && isPlayer(state, offer.from) ? joinDoubt(state, rules, country, offer) : undefined;
    out.push({ type: 'diplomacy.answer', country, offer: offer.id, accept, ...(why ? { why } : {}) });
    if (accept) break; // one yes a day; later offers may no longer fit
  }
  return out;
}

/**
 * Whether a country at war is short of men and could pass a harsher conscription law if it had the
 * Mandate: the computer then holds back its decisions so the Mandate can build up (Germany sat at
 * 80-90 Mandate in 1940 with an empty pool, because decisions always spent it before a law's cost
 * of 150 came in).
 */
export function savingForConscription(state: GameState, rules: PoliticsRules, country: CountryId, shortMilli: number | undefined): boolean {
  if (!shortMilli) return false;
  const p = state.politics[country];
  const c = state.countries[country];
  if (!p || !c || c.recruitable <= 0 || !atWarAtAll(state, country)) return false;
  if (c.manpower * MILLI >= c.recruitable * shortMilli) return false;
  const ladder = rules.laws.conscription;
  const next = ladder[ladder.findIndex((l) => l.id === p.laws.conscription) + 1];
  return !!next && lawAllowed(state, rules, country, next).ok;
}

/** The computer's monthly look at its government and the world. */
export function planPoliticsOrders(state: GameState, rules: PoliticsRules, country: CountryId, workshopsNow?: () => Record<CountryId, number>, land?: LandData): Command[] {
  const ai = rules.ai;
  const p = state.politics[country];
  const c = state.countries[country];
  if (!ai || !p || !c) return [];
  const out: Command[] = [];
  let mandate = c.mandateMilli;
  const day = Math.floor(state.hour / HOURS_PER_DAY);
  const alarm = state.diplomacy.alarmMilli;
  const war = atWarAtAll(state, country);
  const reserve = ai.mandateReserveMilli;

  // 0. Wars it leads: call the faction again, so a member that said no can still come in once
  // its moment comes (Italy turned Germany down in September 1939 and joined in June 1940).
  for (const conflict of state.conflicts) {
    if (!conflict.limited && alliesToCall(state, conflict.id, country).length > 0) out.push({ type: 'diplomacy.callAllies', country, war: conflict.id });
  }

  // 1. Laws: move up the scale as danger grows; at most one change a month.
  if (mandate >= rules.lawChangeCostMilli + reserve) {
    for (const group of LAW_GROUPS) {
      if (group === 'trade') continue;
      const ladder = rules.laws[group];
      const at = ladder.findIndex((l) => l.id === p.laws[group]);
      const next = ladder[at + 1];
      if (!next) continue;
      const wanted = war || (ai.lawAlarmMilli[next.id] !== undefined ? alarm >= ai.lawAlarmMilli[next.id]! : !next.needs && alarm >= 200 && group === 'economy');
      if (!wanted || !lawAllowed(state, rules, country, next).ok) continue;
      out.push({ type: 'politics.setLaw', country, group, law: next.id });
      mandate -= rules.lawChangeCostMilli;
      break;
    }
  }

  // 2. Advisors: what the country needs most.
  if (p.advisors.length < rules.maxAdvisors) {
    const stability = stabilityOf(state, rules, country).totalMilli;
    const ambitious = ai.ambitions.some((a) => a.country === country);
    const wish = [
      ...(stability < 400 ? ['interior_minister'] : []),
      ...(war || alarm >= 400 ? ['war_minister'] : []),
      'party_organiser',
      ...(ambitious ? ['foreign_minister'] : []),
      'planning_minister',
      ...(war ? [] : ['interior_minister']),
    ];
    for (const id of wish) {
      const rule = advisorRule(rules, id);
      if (!rule || p.advisors.includes(id) || mandate < rule.costMilli + reserve) continue;
      out.push({ type: 'politics.hireAdvisor', country, advisor: id });
      mandate -= rule.costMilli;
      break;
    }
  }

  if (overlordOf(state, country)) return out;
  // Worked out only if something below needs it (nothing here changes the state).
  let totals: Record<CountryId, number> | undefined;
  const works = () => (totals ??= workshopsNow ? workshopsNow() : workshopTotals(state));

  // Arms for a country of the same ideology that was attacked, while this one is still at peace;
  // at war, for a partner fighting the same enemy, whatever its government (America and Britain
  // to the Soviet Union from 1941), as long as no enemy stands on its own ground.
  const lend = rules.lendLease?.ai;
  const wartime = lend?.atWar && war ? wartimeLendTarget(state, country, day, works, land) : '';
  if (lend && ((!war && alarm >= lend.minAlarmMilli) || wartime !== '')) {
    let friend = wartime;
    if (friend === '') {
    for (const key of state.wars) {
      const starter = state.diplomacy.warStarters[key];
      if (!starter) continue;
      const [a, b] = key.split('|') as [string, string];
      const victim = starter === a ? b : a;
      if (victim === country || state.politics[victim]?.ideology !== p.ideology || state.politics[starter]?.ideology === p.ideology) continue;
      if (!state.countries[victim] || state.countries[victim]!.overlord !== '') continue;
      if (friend === '' || (works()[victim] ?? 0) > (works()[friend] ?? 0) || ((works()[victim] ?? 0) === (works()[friend] ?? 0) && victim < friend)) friend = victim;
    }
    }
    const share = wartime !== '' ? lend.atWar!.shareMilli : lend.shareMilli, keep = wartime !== '' ? lend.atWar!.keep : lend.keep;
    // Only a friend the arms can actually reach: the order is refused without a way to ship them.
    if (friend !== '' && rules.lendLease?.stream && land && planWay(state, land, country, friend).link === 'none') friend = '';
    if (friend !== '') {
      let kinds = 0;
      for (const equipment of Object.keys(c.stockpile).sort()) {
        const amount = Math.floor((((c.stockpile[equipment] ?? 0) - keep) * share) / 1000);
        if (amount <= 0) continue;
        out.push({ type: 'diplomacy.lendLease', country, target: friend, equipment, amount });
        if (++kinds >= lend.maxKinds) break;
      }
      // Raw materials the friend is short of beside it: aluminium, rubber, chromium, tungsten above all.
      if (lend.rawShareMilli && lend.rawOverMilli && lend.rawKinds) {
        let rawKinds = 0;
        const theirs = state.countries[friend]!.resourceStock;
        for (const resource of [...lend.rawKinds].sort()) {
          if ((c.lendLease ?? []).some((s) => s.raw && s.to === friend && s.equipment === resource)) continue;
          const mine = c.resourceStock[resource] ?? 0;
          if (mine * MILLI <= (theirs[resource] ?? 0) * lend.rawOverMilli) continue;
          const amount = Math.floor((mine * lend.rawShareMilli) / MILLI);
          if (amount <= 0) continue;
          out.push({ type: 'diplomacy.lendLease', country, target: friend, equipment: resource, amount });
          if (++rawKinds >= lend.maxKinds) break;
        }
      }
    }
  }

  // 3. Factions: ask to join one led by a country we lean to, or found one when big enough.
  if (!factionOf(state, country)) {
    let asked = false;
    const leanFrom = isFree(state) ? undefined : ai.leaningsFrom?.[country];
    for (const leader of leanFrom && day < dayFromText(leanFrom) ? [] : ai.leanings[country] ?? []) {
      const f = factionOf(state, leader);
      if (!f || f.leader !== leader || !wouldJoin(state, rules, country, leader)) continue;
      const cmd: PoliticsCommand = { type: 'diplomacy.askToJoin', country, faction: f.id };
      if (valid(state, rules, cmd)) { out.push(cmd); asked = true; break; }
    }
    const notBefore = isFree(state) ? undefined : ai.factionNotBefore[country];
    const leaderOfMine = (ai.leanings[country] ?? []).some((l) => factionOf(state, l)?.leader === l);
    if (!asked && !leaderOfMine && !isolated(state, ai, country) && (works()[country] ?? 0) >= ai.factionMinWorkshops && alarm >= ai.factionMinAlarmMilli && (!notBefore || day >= dayFromText(notBefore))) {
      const name = (ai.factionNames[country] ?? ai.factionNames.default ?? 'Alliance of {leader}').replace('{leader}', c.name);
      const cmd: PoliticsCommand = { type: 'diplomacy.createFaction', country, name };
      if (mandate >= rules.faction.createCostMilli + reserve && valid(state, rules, cmd)) {
        out.push(cmd);
        mandate -= rules.faction.createCostMilli;
      }
    }
  }

  // 4. Guarantees: a large democracy shields countries that someone else is preparing to attack.
  if (p.ideology === 'democratic' && !isolated(state, ai, country) && (works()[country] ?? 0) >= ai.guaranteeMinWorkshops && alarm >= ai.guaranteeMinAlarmMilli) {
    let given = 0;
    for (const aggressor of sortedIds(state.politics)) {
      const ap = state.politics[aggressor]!;
      if (aggressor === country || ap.ideology === 'democratic' || areAllied(state, country, aggressor)) continue;
      const targets = [...ap.justifying.map((j) => j.target), ...ap.warGoals.map((g) => g.target)];
      for (const target of targets) {
        if (given >= 1 || target === country || guarantees(state, country, target)) continue;
        const tp = state.politics[target];
        if (!tp || affinity(ai, p.ideology, tp.ideology) < ai.threatenedAcceptAffinityMilli) continue;
        // Not a country in the aggressor's own camp (Albania under Italy), nor one preparing a war of its own.
        if (leansTo(ai, target, aggressor) && !leansTo(ai, target, country)) continue;
        if (tp.justifying.length > 0 || tp.warGoals.length > 0) continue;
        const cmd: PoliticsCommand = { type: 'diplomacy.guarantee', country, target };
        if (mandate >= rules.guarantee.costMilli + reserve && valid(state, rules, cmd)) {
          out.push(cmd);
          mandate -= rules.guarantee.costMilli;
          given += 1;
        }
      }
    }
  }

  // 5. Ambitions: prepare a war goal, then use it when strong enough.
  let sizes: Record<CountryId, number> | undefined;
  const armyOf = (id: CountryId) => (sizes ??= armySizes(state))[id] ?? 0;
  if (isFree(state)) {
    // Free play: no dates. Weigh every neighbour (src/sim/freeplay.ts) and prepare a war on the best.
    if (!land || !ai.free) return out;
    const ownWars = state.conflicts.filter((x) => x.attackers.includes(country) || x.defenders.includes(country)).length;
    const sidesOf = (target: CountryId) => {
      const sides = warSides(state, country, target, rules);
      const core = new Set([target, ...(factionOf(state, target)?.members ?? [])]);
      return { ours: sides.attackers, theirs: sides.defenders.filter((x) => core.has(x) || overlordOf(state, x) === target) };
    };
    const scores = freeWarScores(state, ai, country, land, armyOf, sidesOf, ownWars);
    const ready = scores.filter((s) => hasWarGoal(state, country, s.target))[0];
    const best = ready ?? bestFreeWar(scores, ai);
    if (!best) return out;
    const target = best.target;
    if (hasWarGoal(state, country, target)) {
      if (underTreaty(state, country, target) && rules.treaty) {
        if (treatyBreakWait(state, rules.treaty, country, target) > 0) return out;
        out.push({ type: 'treaty.break', country, target });
      } else if (canDeclareWar(state, rules, country, target).ok) {
        out.push({ type: 'diplomacy.declareWar', country, target });
        if (noting()) note(state.hour, country, target, 'plan.war', { target, why: 'free-play score', ours: armyOf(country), theirs: armyOf(target), needMilli: 0 });
      }
      return out;
    }
    const cmd: PoliticsCommand = { type: 'diplomacy.justify', country, target };
    if (!isJustifying(state, country, target) && mandate >= rules.justify.costMilli && valid(state, rules, cmd)) out.push(cmd);
    return out;
  }
  for (const amb of ai.ambitions) {
    if (amb.country !== country) continue;
    if (day < dayFromText(amb.notBefore)) {
      // A dated war needs its war goal ready on the day: Japan had its case against Britain and the
      // Netherlands as well as the United States when it struck on 7 December 1941. Justifying starts
      // when the time it takes (plus a month, for Mandate and the limit on goals at once) would just end on that date; the war itself still waits.
      const target = amb.target;
      // (A war that waits on another war, as the Low Countries waited on France, is justified ahead
      // too: Germany struck the Netherlands, Belgium and Luxembourg on one day, 10 May 1940.)
      if (amb.onlyIfTargetAtWar || !state.countries[target] || overlordOf(state, target) || !ownsLand(state, target) || isAtWar(state, country, target) || hasWarGoal(state, country, target) || isJustifying(state, country, target)) continue;
      if (day + justifyDays(state, rules, country, target) + 30 < dayFromText(amb.notBefore)) continue;
      const cmd: PoliticsCommand = { type: 'diplomacy.justify', country, target };
      if (mandate >= rules.justify.costMilli && valid(state, rules, cmd)) {
        out.push(cmd);
        mandate -= rules.justify.costMilli;
        break;
      }
      continue;
    }
    if (amb.notAfter && day > dayFromText(amb.notAfter)) continue;
    const target = amb.target;
    // Not a government without land of its own: there is nothing left to take.
    if (!state.countries[target] || isAtWar(state, country, target) || overlordOf(state, target) || !ownsLand(state, target)) continue;
    if (amb.onlyIfTargetAtWar && !atWarAtAll(state, target)) continue;
    if (amb.onlyIfAtWarWith && !isAtWar(state, country, amb.onlyIfAtWarWith)) continue;
    if (amb.notWhileFighting?.some((c) => isAtWar(state, country, c) && stillStanding(state, c))) continue;
    // Only one new war at a time: finish what is under way first, unless it is going well.
    if (war && !amb.whileAtWar && !hasWarGoal(state, country, target)) continue;
    if (hasWarGoal(state, country, target)) {
      // The computer weighs its side against the target and the target's own faction. It gambles that
      // pacts and guarantees will not all be honoured with full force, as the aggressors of the 1930s did.
      const sides = warSides(state, country, target, rules);
      const ours = sides.attackers.reduce((n, x) => n + armyOf(x), 0);
      const core = new Set([target, ...(factionOf(state, target)?.members ?? [])]);
      const theirs = sides.defenders.filter((x) => core.has(x) || overlordOf(state, x) === target).reduce((n, x) => n + armyOf(x), 0);
      const ratio = amb.minRatioMilli ?? ai.strengthRatioMilli;
      // A treaty in the way is broken in public first; war follows at the next look.
      if (ours * 1000 >= theirs * ratio && underTreaty(state, country, target) && rules.treaty) {
        if (treatyBreakWait(state, rules.treaty, country, target) > 0) continue;
        out.push({ type: 'treaty.break', country, target });
        break;
      }
      if (ours * 1000 >= theirs * ratio && canDeclareWar(state, rules, country, target).ok) {
        out.push({ type: 'diplomacy.declareWar', country, target });
        if (noting()) note(state.hour, country, target, 'plan.war', { target, why: `ambition from ${amb.notBefore}`, ours, theirs, needMilli: ratio });
        // Wars meant to go with one already on (whileAtWar) are all declared on the same day, as the
        // Low Countries were in 1940, rather than one a month (the army waited weeks for each).
        if (amb.whileAtWar) continue;
        break;
      }
      if (noting()) note(state.hour, country, target, 'plan.warWait', { target, ours, theirs, needMilli: ratio, why: ours * 1000 < theirs * ratio ? 'too weak' : (() => { const c = canDeclareWar(state, rules, country, target); return c.ok ? 'cannot declare' : c.reason; })() });
      continue;
    }
    const cmd: PoliticsCommand = { type: 'diplomacy.justify', country, target };
    if (!isJustifying(state, country, target) && mandate >= rules.justify.costMilli && valid(state, rules, cmd)) {
      out.push(cmd);
      mandate -= rules.justify.costMilli;
      break;
    }
  }
  return out;
}

/** True while a country holds its own capital (no enemy stands in it). */
function stillStanding(state: GameState, country: CountryId): boolean {
  const capital = state.countries[country]?.capital ?? 0;
  const holder = capital > 0 ? state.control[capital] : undefined;
  return holder === undefined || holder === country || !isAtWar(state, country, holder);
}

/** It will not tie its hands towards a country it means to attack, now or later. */
function meansWarOn(state: GameState, rules: PoliticsRules, country: CountryId, target: CountryId): boolean {
  const day = Math.floor(state.hour / HOURS_PER_DAY);
  return hasWarGoal(state, country, target) || isJustifying(state, country, target) || (!isFree(state) && (rules.ai?.ambitions ?? []).some((a) => a.country === country && a.target === target && day + 365 >= dayFromText(a.notBefore)));
}

/** Why a country turns down a treaty a person proposes: we threaten it, it has plans of its own, we are rivals, it thinks too little of us, or it has nothing to fear from us. */
export type TreatyDoubt = 'threat' | 'plans' | 'rival' | 'opinion' | 'weak';

/**
 * What stands in the way of `country` signing a treaty that a person playing `from` proposes, or undefined when it
 * would sign. Stricter than the computer countries are with one another (`wouldSignTreaty`), whose treaties follow
 * history: a person must not be able to sign away every threat in a week. `seeks`: the country's own strategy wants it.
 */
export function treatyDoubt(state: GameState, rules: PoliticsRules, country: CountryId, from: CountryId, seeks: boolean, land?: LandData, armies = armySizes(state)): TreatyDoubt | undefined {
  if (hasWarGoal(state, from, country) || isJustifying(state, from, country)) return 'threat';
  if (meansWarOn(state, rules, country, from)) return 'plans';
  if (seeks) return undefined;
  if (state.strategy?.[country]?.rival === from) return 'rival';
  if (rules.relations && opinionOf(state, rules.relations, country, from, rules.ai, land).totalMilli < (rules.treaty?.playerMinOpinionMilli ?? -MILLI * MILLI)) return 'opinion';
  return wouldSignTreaty(state, country, from, armies, () => false) ? undefined : 'weak';
}

/** Answers to treaty offers waiting for this country. Run daily, like faction answers. */
export function planTreatyAnswers(state: GameState, rules: PoliticsRules, country: CountryId, seeks: (from: CountryId) => boolean = () => false, land?: LandData): Command[] {
  const offers = (state.diplomacy.treatyOffers ?? []).filter((o) => o.to === country);
  if (offers.length === 0) return [];
  const armies = armySizes(state);
  const wants = (target: CountryId) => meansWarOn(state, rules, country, target);
  // A treaty its own strategy seeks is signed whatever the odds, unless it means to attack.
  return offers.map((o): Command => {
    if (isPlayer(state, o.from)) {
      const why = treatyDoubt(state, rules, country, o.from, seeks(o.from), land, armies);
      return { type: 'treaty.answer', country, from: o.from, accept: !why, ...(why ? { why } : {}) };
    }
    return { type: 'treaty.answer', country, from: o.from, accept: (seeks(o.from) && !wants(o.from)) || wouldSignTreaty(state, country, o.from, armies, wants) };
  });
}

/**
 * Whom a country at war arms this month: a country at war with one of its enemies and not with it,
 * that owns land and is no one's subject.
 * The partners take turns month by month, largest industry first, so Britain, the Soviet Union and
 * China each get a share. None while an enemy holds ground of the giver's own.
 */
function wartimeLendTarget(state: GameState, country: CountryId, day: number, works: () => Record<CountryId, number>, land?: LandData): CountryId {
  const enemies = new Set<CountryId>();
  for (const key of state.wars) {
    const [a, b] = key.split('|') as [CountryId, CountryId];
    if (a === country) enemies.add(b);
    else if (b === country) enemies.add(a);
  }
  // Invaded itself: it keeps what it makes. (`control` lists only provinces held by someone other than their owner.)
  if (land) {
    for (const p in state.control) {
      const holder = state.control[Number(p)]!;
      if (enemies.has(holder) && state.states[land.state[Number(p)]!]?.owner === country) return '';
    }
  }
  const partners: CountryId[] = [];
  for (const key of state.wars) {
    const [a, b] = key.split('|') as [CountryId, CountryId];
    for (const [them, foe] of [[a, b], [b, a]] as const) {
      if (them === country || !enemies.has(foe) || enemies.has(them) || partners.includes(them)) continue;
      const other = state.countries[them];
      if (!other || other.overlord !== '' || !ownsLand(state, them)) continue;
      partners.push(them);
    }
  }
  if (partners.length === 0) return '';
  partners.sort((x, y) => (works()[y] ?? 0) - (works()[x] ?? 0) || (x < y ? -1 : 1));
  return partners[Math.floor(day / 30) % partners.length]!;
}
