import { fill, locale, localise } from './language';
import type { Modifiers, WorldEffect } from '../../sim';
import { en } from './en';
import { at } from './agendas.en';
import { eventStory } from './events-story.en';

/**
 * English text for events, decisions, treaties, demands and the effects they share with Agenda
 * goals. The events and decisions of the first builds kept their text in en.ts; everything
 * added since lives in events-story.en.ts, and `et` looks in both. Keys:
 * `event.<id>.title`, `event.<id>.text`, `event.<id>.<option>`, `decision.<id>.title`,
 * `decision.<id>.text`, `condition.<id>`. All FrontWar's own wording.
 */
export const effectText: Record<string, string> = {
  'effect.w.stability': 'Stability {sign}{n}%{who}',
  'effect.w.warSupport': 'War support {sign}{n}%{who}',
  'effect.w.popularity': 'Support for {ideology} {sign}{n}%{who}',
  'effect.w.alarm': 'World Alarm {sign}{n}%',
  'effect.w.guarantee': '{by} guarantees {of}',
  'effect.w.endGuarantee': '{by} no longer guarantees {of}',
  'effect.w.joinFactionOf': '{country} joins the faction of {of}, and its wars',
  'effect.w.leaveFaction': '{country} leaves its faction',
  'effect.w.treaty': 'Non-aggression treaty between {a} and {b} for {years} {years:year|years}',
  'effect.w.breakTreaty': 'The treaty between {a} and {b} ends',
  'effect.w.warGoal': '{by} gets a war goal on {on}',
  'effect.w.war': '{attacker} goes to war with {target}{limited}',
  'effect.w.limited': ' (a border war: allies stay out)',
  'effect.w.peace': '{a} makes peace with {b}',
  'effect.w.peaceAll': '{a} makes peace with all its enemies',
  'effect.w.give': '{n} {what} handed to {to}, if we have them',
  'effect.w.convoysWord': 'convoys',
  'effect.w.demand': '{from} demands {list} from its owner, who may give way or refuse',
  'effect.w.transferStates': '{list} go to {to}',
  'effect.w.asks': '{target} is asked, and may give way or refuse. A refusal means war.',
  'event.first.title': '{matter}: our word first',
  'event.first.text': 'Nothing has been sent to {target} yet. If we send the demand, they must give way or be at war with us. If we hold back, the matter is dropped for good.',
  'event.first.demand': 'Send the demand',
  'event.first.hold': 'Hold back',
  'event.first.war': 'Declare war at once',
  'effect.w.annexedBy': '{country} becomes part of {to}',
  'effect.w.raise': '{n} new {formation} {n:formation|formations} at the capital{who}',
  'effect.w.manpower': '{sign}{n} {n:man|men} for the army',
  'effect.w.equipment': '{sign}{n} {equipment}',
  'effect.w.convoys': '{sign}{n} {n:convoy|convoys}',
  'effect.w.command': '{sign}{n} command power',
  'effect.w.mandate': '{sign}{n} Mandate',
  'effect.w.condition': 'Condition: {name} ({length})',
  'effect.w.endCondition': 'Ends the Condition {name}',
  'effect.w.days': '{n} {n:day|days}',
  'effect.w.forGood': 'until ended',
  'effect.w.arsenal': 'One more Arsenal in the capital\'s state, or where there is most room',
  'effect.w.workshop': 'One more Workshop in the capital\'s state, or where there is most room',
  'effect.w.shipyard': 'One more Shipyard on the capital\'s coast, or on your coast with most room',
  'effect.w.infrastructure': 'One more level of infrastructure in the capital\'s state',
  'effect.w.forts': 'One more level of forts in the capital\'s state',
  'effect.w.level.antiAir': 'One more level of anti-aircraft guns in the capital\'s state',
  'effect.w.level.radar': 'One more level of radar in the capital\'s state',
  'effect.w.level.coastalForts': 'One more level of coastal forts on the capital\'s coast, or your first other coast',
  'effect.w.level.refineries': 'One more refinery in the capital\'s state',
  'effect.w.infrastructureIn': '+{n} infrastructure in the states you own among {list}',
  'effect.w.resource': '{sign}{n} thousand tonnes of {resource} a year',
  'effect.w.nothing': 'Nothing changes',
  'ideology.own': 'the government\'s ideology',
  'ideology.democratic': 'democracy',
  'ideology.fascist': 'fascism',
  'ideology.communist': 'communism',
  'ideology.authoritarian': 'authoritarian rule',

  // Demands made during play (event ID demand.<country>)
  'event.demand.title': 'Demands from {from}',
  'event.demand.text': '{from} demands that we hand over {list}. If we give way, the land is theirs without a shot. If we refuse, {from} will have every excuse it needs for war.',
  'event.demand.yield': 'Give way: hand the land over',
  'event.demand.refuse': 'Refuse: {from} gains a war goal on us',

  // Treaties
  'guarantee.title': '{from} asks for our guarantee',
  'guarantee.text': '{from} wants our promise to fight beside them if they are attacked.',
  'guarantee.accept': 'Give the guarantee',
  'guarantee.refuse': 'Refuse',
  'guarantee.does': 'If you accept and {from} is attacked, you are at war with the attacker. Refusing costs nothing. With no answer by {date}, no guarantee is given.',
  'treaty.title': 'Non-aggression treaties',
  'treaty.offer': 'Offer a non-aggression treaty',
  'treaty.offerWhy': 'Costs {cost} Mandate. If {name} accepts, neither of you can declare war on the other for {years} {years:year|years} unless one breaks the treaty.',
  'treaty.holds': 'Non-aggression treaty until {date}',
  'treaty.break': 'Break the treaty',
  'treaty.breakWhy': 'Costs {mandate} Mandate and {stability}% stability, and raises world Alarm by {alarm}%. Then war is possible.',
  'treaty.offered': '{from} offers us a non-aggression treaty',
  'treaty.accept': 'Sign',
  'treaty.refuse': 'Decline',
  'news.treaty': '{a} and {b} sign a non-aggression treaty',
  'news.treatyBroken': '{a} breaks its treaty with {b}',
  'news.demand': '{a} makes demands on {b}',
  'news.demandMet': '{a} gives way to the demands of {b}',
  'news.demandRefused': '{a} refuses the demands of {b}',
  'news.peaceOffered': '{a} offers {b} a white peace',
  'news.peaceRefused': '{a} turns down peace with {b}',
  'news.whitePeace': '{a} and {b} make a white peace',
  'news.factionKicked': '{a} is thrown out of {detail} by {b}',
  'news.factionLeader': '{a} takes over the leadership of {detail} from {b}',
  'news.subjectFreed': '{a} breaks free of {b}',
  'news.subjectIntegrated': '{a} becomes part of {b}',
  'news.expedition': '{a} lends {detail} {detail:formation|formations} to {b}',
  'news.risingBacked': '{a} backs a rising in {b}',
};

const all: Record<string, string> = { ...(en as Record<string, string>), ...effectText, ...eventStory };

export function hasEventText(key: string): boolean {
  return all[key] !== undefined;
}

/** The text before values are filled in. */
export function eventRaw(key: string): string | undefined {
  return all[key];
}

/** Text for events, decisions and effects. Unknown keys come back as the key, so gaps show in play and fail the tests. */
export function et(key: string, values: Record<string, string | number> = {}): string {
  return fill(localise(key, all[key] ?? key), values);
}

/** The text key of a waiting event: demands share one set of text. */
export function eventKey(event: string): string {
  return event.startsWith('demand.') ? 'demand' : event;
}

const sign = (n: number) => (n >= 0 ? '+' : '−');

export interface Names {
  country: (id: string) => string;
  state: (id: string) => string;
  /** Days a treaty runs when an effect does not say. */
  treatyDays?: number;
  /** What each Condition does, so an answer that brings one can say so. */
  conditions?: Record<string, Modifiers>;
}

/** What a Condition does, one line for each figure it moves. */
export function describeModifiers(mods: Modifiers): string[] {
  return Object.entries(mods).map(([key, milli]) => at(`modifier.${key}`, { sign: sign(milli!), n: key === 'dailyMandateMilli' ? Math.abs(milli!) / 1000 : Math.abs(milli!) / 10 }));
}

/** One line in plain words for an effect. `self` is the country '@' stands for. */
export function describeWorldEffect(e: WorldEffect | { type: string; [k: string]: unknown }, self: string, names: Names): string {
  const c = (id: unknown) => names.country(id === undefined || id === '@' ? self : String(id));
  const who = (id: unknown) => (id === undefined || id === '@' ? '' : ` (${c(id)})`);
  const x = e as WorldEffect;
  switch (x.type) {
    case 'stability': case 'warSupport': return et(`effect.w.${x.type}`, { sign: sign(x.milli), n: Math.abs(x.milli) / 10, who: who(x.country) });
    case 'popularity': return et('effect.w.popularity', { ideology: x.ideology === '@' ? et('ideology.own') : et(`ideology.${x.ideology}`), sign: sign(x.milli), n: Math.abs(x.milli) / 10, who: who(x.country) });
    case 'alarm': return et('effect.w.alarm', { sign: sign(x.milli), n: Math.abs(x.milli) / 10 });
    case 'guarantee': case 'endGuarantee': return et(`effect.w.${x.type}`, { by: c(x.by), of: c(x.of) });
    case 'joinFactionOf': return et('effect.w.joinFactionOf', { country: c(x.country), of: c(x.of) });
    case 'leaveFaction': return et('effect.w.leaveFaction', { country: c(x.country) });
    case 'treaty': return et('effect.w.treaty', { a: c(x.a), b: c(x.b), years: Math.round((x.days ?? names.treatyDays ?? 3650) / 365) });
    case 'breakTreaty': return et('effect.w.breakTreaty', { a: c(x.a), b: c(x.b) });
    case 'warGoal': return et('effect.w.warGoal', { by: c(x.by), on: c(x.on) });
    case 'war': return et('effect.w.war', { attacker: c(x.attacker), target: c(x.target), limited: x.limited ? et('effect.w.limited') : '' });
    case 'peace': return x.b === undefined ? et('effect.w.peaceAll', { a: c(x.a) }) : et('effect.w.peace', { a: c(x.a), b: c(x.b) });
    case 'give': return et('effect.w.give', { n: x.amount, what: x.equipment ? at(`equipment.${x.equipment}`) : et('effect.w.convoysWord'), to: c(x.to) });
    case 'resource': return et('effect.w.resource', { sign: sign(x.amount), n: Math.abs(x.amount), resource: x.resource });
    case 'infrastructureIn': return et('effect.w.infrastructureIn', { n: x.levels, list: x.states.map(names.state).join(', ') });
    case 'demand': return et('effect.w.demand', { from: c(x.from), list: x.states.map(names.state).join(', ') });
    case 'transferStates': return et('effect.w.transferStates', { list: x.states.map(names.state).join(', '), to: c(x.to) });
    case 'annexedBy': return et('effect.w.annexedBy', { country: c(x.country), to: c(x.to) });
    case 'raise': return et('effect.w.raise', { n: x.count, formation: x.formation.replace(/_/g, ' '), who: who(x.country) });
    case 'manpower': return et('effect.w.manpower', { sign: sign(x.amount), n: Math.abs(x.amount).toLocaleString(locale()) });
    case 'equipment': return et('effect.w.equipment', { sign: sign(x.amount), n: Math.abs(x.amount), equipment: at(`equipment.${x.equipment}`) });
    case 'convoys': return et('effect.w.convoys', { sign: sign(x.count), n: Math.abs(x.count) });
    case 'command': return et('effect.w.command', { sign: sign(x.amountMilli), n: Math.abs(x.amountMilli) / 1000 });
    case 'mandate': return et('effect.w.mandate', { sign: sign(x.amountMilli), n: Math.abs(x.amountMilli) / 1000 });
    case 'leader': {
      const parts = [x.government && et('effect.w.leader.government', { name: x.government }), x.state && et('effect.w.leader.state', { name: x.state }), x.ideology && et('effect.w.leader.ideology', { name: et(`ideology.${x.ideology}`) })].filter(Boolean);
      return et('effect.w.leader', { who: parts.join(', ') }) + who(x.country);
    }
    case 'condition': return et('effect.w.condition', { name: et(`condition.${x.condition}`), length: x.days > 0 ? et('effect.w.days', { n: x.days }) : et('effect.w.forGood') }) + who(x.country) + (names.conditions?.[x.condition] ? `: ${describeModifiers(names.conditions[x.condition]!).join(', ')}` : '');
    case 'endCondition': return et('effect.w.endCondition', { name: et(`condition.${x.condition}`) });
  }
  const other = e as { type: string; building?: string; resource?: string; amount?: number };
  if (other.type === 'level') return et(`effect.w.level.${other.building}`);
  return et(`effect.w.${other.type}`);
}
