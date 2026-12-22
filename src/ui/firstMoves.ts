import { agendaOf, economyLedger, productionLedger, researchSlots, treeOf, type EconomyRules, type GameState, type ResearchRules } from '../sim';

/** The screens a new game sends the player to first, in the order that makes sense. */
export const FIRST_MOVES = ['agenda', 'research', 'production', 'armies', 'construction'] as const;
export type FirstMoveId = (typeof FIRST_MOVES)[number];

/** The moves the staff have already made for the player (src/sim/starting.ts): labelled as such. */
export const SET_UP: readonly FirstMoveId[] = ['production', 'armies'];

export interface FirstMove {
  id: FirstMoveId;
  done: boolean;
}

/** Days after the start during which the reminder of the first moves stays in the top bar. */
export const FIRST_MOVES_DAYS = 60;

/**
 * The first moves of a new game and which are done. The staff set up lines and armies on the first day
 * (src/sim/starting.ts), so those two are done once the player has looked at them (`visited`). A move a
 * country cannot make (no Arsenals, no formations, no Agenda) is left out. Read from the state alone.
 */
export function firstMoves(state: GameState, rules: EconomyRules, research: ResearchRules, player: string, visited: ReadonlySet<string>): FirstMove[] {
  const me = state.countries[player];
  if (!me) return [];
  const out: FirstMove[] = [];
  const agenda = agendaOf(state, player);
  if (rules.agendas && (treeOf(rules.agendas, player)?.goals.length ?? 0) > 0) out.push({ id: 'agenda', done: agenda.current !== '' || agenda.done.length > 0 });
  out.push({ id: 'research', done: me.research.active.length >= researchSlots(state, research, player).total });
  const production = productionLedger(state, rules, player);
  if (production.arsenals > 0) out.push({ id: 'production', done: visited.has('production') && production.idle === 0 });
  if (Object.values(state.units).some((u) => u.owner === player)) out.push({ id: 'armies', done: visited.has('armies') });
  out.push({ id: 'construction', done: me.construction.length > 0 && economyLedger(state, rules, player).idle === 0 });
  return out;
}
