import { MILLI, type AgendaBook, type AgendaCheck, type AgendaEffect, type GameState, type Modifiers } from '../sim';
import { at } from './lang/agendas.en';
import { describeWorldEffect } from './lang/events.en';
import { rt } from './lang/research.en';
import { countryName as nameOf } from './names';

const sign = (n: number) => (n >= 0 ? '+' : '−');
const list = (items: string[]) => items.join(', ');

/** Words for what Agenda goals need and give: for the Agenda screen and the news of a finished goal. */
export function agendaWords(state: GameState, book: AgendaBook, player: string, stateName: (id: string) => string) {
  const countryName = (id: string) => nameOf(state, id);

  const describeCheck = (c: AgendaCheck): string => {
    switch (c.type) {
      case 'exists': case 'gone': return at(`check.${c.type}`, { country: countryName(c.country) });
      case 'owns': return at('check.owns', { state: stateName(c.state) });
      case 'ownedBy': return at('check.ownedBy', { state: stateName(c.state), country: countryName(c.country) });
      case 'fromYear': return at('check.fromYear', { year: c.year });
      case 'workshopsAtLeast': return at('check.workshopsAtLeast', { count: c.count });
      case 'atWarWith': case 'allied': return at(`check.${c.type}`, { country: countryName(c.country) });
      case 'alarmAtLeast': return at('check.alarmAtLeast', { n: c.milli / 10 });
      case 'ideology': return at('check.ideology', { list: c.ideologies.map((i) => at(`ideology.${i}`)).join(' or ') });
      default: return at(`check.${c.type}`);
    }
  };

  const where = (e: { states?: string[]; fallback?: string }) =>
    e.states && e.states.length > 0 ? at('effect.in', { list: list(e.states.map(stateName)) }) : e.fallback === 'capital' ? at('effect.byCapital') : '';

  const describeModifiers = (mods: Modifiers): string[] =>
    Object.entries(mods).map(([key, milli]) => {
      const value = key === 'dailyMandateMilli' ? Math.abs(milli!) / MILLI : Math.abs(milli!) / 10;
      return at(`modifier.${key}`, { sign: sign(milli!), n: value });
    });

  const describeEffect = (e: AgendaEffect): string[] => {
    switch (e.type) {
      case 'mandate': return [at('effect.mandate', { sign: sign(e.amount), n: Math.abs(e.amount) })];
      case 'build': return [at(`effect.build.${e.building}`, { n: e.count, where: where(e) })];
      case 'slots': return [at('effect.slots', { n: e.count, where: where(e) })];
      case 'resource': return [at('effect.resource', { sign: sign(e.amount), n: Math.abs(e.amount), resource: at(`resource.${e.resource}`), where: where(e) })];
      case 'equipment': return [at('effect.equipment', { n: e.amount, equipment: at(`equipment.${e.equipment}`) })];
      case 'convoys': return [at('effect.convoys', { n: e.amount })];
      case 'researchBonus': return [at('effect.researchBonus', { branch: rt(`research.branch.${e.branch}`), n: e.milli / 10, uses: e.uses === 1 ? at('effect.researchBonus.one') : at('effect.researchBonus.many', { n: e.uses }) })];
      case 'researchSlot': return [at('effect.researchSlot', { n: e.count })];
      case 'stability': case 'warSupport': return [at(`effect.${e.type}`, { sign: sign(e.milli), n: Math.abs(e.milli) / 10 })];
      case 'condition': {
        const length = e.days > 0 ? at('agenda.days', { n: e.days }) : at('agenda.permanent');
        return [`${at('effect.condition', { name: at(`condition.${e.condition}`), length })}: ${list(describeModifiers(book.conditions[e.condition] ?? {}))}`];
      }
      case 'endCondition': return [at('effect.endCondition', { name: at(`condition.${e.condition}`) })];
      case 'annex': return [at('effect.annex', { country: countryName(e.country) }), at('agenda.placeholder')];
      case 'takeStates': return [at('effect.takeStates', { list: list(e.states.map(stateName)) }), at('agenda.placeholder')];
      default: return [describeWorldEffect(e, player, { country: countryName, state: stateName })];
    }
  };

  return { describeCheck, describeModifiers, describeEffect };
}
