import { locale } from './lang/language';
import { agendaOf, economyLedger, equipmentLedger, productionLedger, enemiesOf, garrisonNeeds, validateCommand, researchSlots, sortedIds, treeOf, underTreaty, type EconomyRules, type GameState, type LandData, type ResearchRules, type SupplyLine } from '../sim';
import { wt } from './lang/war.en';
import { countryName } from './names';

export interface Alert {
  id: string;
  text: string;
}

/**
 * What needs the player's attention right now. Worked out fresh from the state each time it is
 * shown: nothing is stored, so alerts can never go stale or change the game.
 */
export function alertsFor(state: GameState, land: LandData | undefined, rules: EconomyRules, research: ResearchRules, player: string, supply?: Map<string, SupplyLine>): Alert[] {
  const me = state.countries[player];
  if (!me) return [];
  const out: Alert[] = [];
  const add = (id: string, values: Record<string, string | number> = {}) => out.push({ id, text: wt(`alert.${id}`, values) });
  if (state.events?.pending.some((p) => p.country === player)) add('event');
  if (state.conferences.some((c) => c.seats.some((s) => s.country === player && s.demands === null))) add('conference');
  const slots = researchSlots(state, research, player).total - me.research.active.length;
  if (slots > 0) add('research', { n: slots });
  const agenda = agendaOf(state, player);
  if (rules.agendas && agenda.current === '' && (treeOf(rules.agendas, player)?.goals.length ?? 0) > agenda.done.length) add('agenda');
  const ledger = economyLedger(state, rules, player);
  if (ledger.idle > 0) add('workshops', { n: ledger.idle });
  if (me.production.length === 0 && sortedIds(state.states).some((id) => state.states[id]!.owner === player && state.states[id]!.arsenals > 0)) add('arsenals');
  const idleArsenals = productionLedger(state, rules, player).idle;
  if (me.production.length > 0 && idleArsenals > 0) add('idleArsenals', { n: idleArsenals });
  if (land) {
    const short = equipmentLedger(state, rules, land, player).filter((e) => e.shortfall > 0).length;
    if (short > 0) add('equipment', { n: short });
    const fields = new Set<number>();
    for (const id in state.units) {
      const u = state.units[id]!;
      if (u.owner === player && u.lastCombatHour >= 0 && u.lastCombatHour >= state.hour - 2) fields.add(u.province);
    }
    if (fields.size > 0) add('battles', { n: fields.size });
  }
  const offers = state.diplomacy?.offers.filter((o) => o.to === player).length ?? 0;
  if (offers > 0) add('offers', { n: offers });
  const atWar = state.wars.some((w) => w.split('|').includes(player));
  if (supply && land) {
    let hungry = 0;
    for (const line of supply.values()) if (line.country === player && line.supplyMilli < land.rules.supply.lowSupplyMilli) hungry += line.formations;
    if (hungry > 0) add('supply', { n: hungry });
  }
  if (atWar && land) {
    let lost = 0;
    for (const p in state.control) if (state.control[p] !== player && state.states[land.state[Number(p)] ?? '']?.owner === player) lost++;
    if (lost > 0) add('invaded', { n: lost });
    if (me.manpower < 20_000) add('manpower', { n: me.manpower.toLocaleString(locale()) });
    let loose = 0;
    const inArmy = new Set<string>();
    for (const id in state.armies) if (state.armies[id]!.owner === player) for (const u of state.armies[id]!.units) inArmy.add(u);
    for (const id in state.units) if (state.units[id]!.owner === player && !inArmy.has(id)) loose++;
    if (loose > 0) add('loose', { n: loose });
    if ((me.resourceStock.oil ?? 0) === 0) add('oil');
  }
  if (land?.peace?.occupation.laws) {
    const need = garrisonNeeds(state, land.peace, player).total;
    if (need > 0 && (me.garrison ?? 0) * 10 < need * 9) add('garrison', { have: (me.garrison ?? 0).toLocaleString(locale()), need: need.toLocaleString(locale()) });
    const day = Math.floor(state.hour / 24);
    const occ = land.peace.occupation;
    let struck = 0, restless = 0;
    for (const id in state.occupation) {
      const o = state.occupation[id]!;
      if (o.occupier !== player) continue;
      if (o.sabotageDay !== undefined && day - o.sabotageDay <= 30) struck++;
      const home = o.annexed ? state.states[id]!.core : state.states[id]!.owner;
      if (o.resistanceMilli >= occ.uprisingMilli - 100 && state.wars.includes(home < player ? `${home}|${player}` : `${player}|${home}`)) restless++;
    }
    if (struck > 0) add('sabotage', { n: struck });
    if (restless > 0) add('rising', { n: restless });
    if (occ.collaboration && me.mandateMilli >= occ.collaboration.costMandateMilli) {
      for (const enemy of enemiesOf(state, player).sort()) {
        if (!validateCommand(state, { type: 'occupation.collaborate', country: player, target: enemy }, rules, land).ok) continue;
        add('collaborate', { name: countryName(state, enemy) });
        break;
      }
    }
  }
  for (const goal of state.politics[player]?.warGoals ?? []) if (!underTreaty(state, player, goal.target)) add('warGoal', { name: countryName(state, goal.target) });
  return out;
}
