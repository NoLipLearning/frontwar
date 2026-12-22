import { fill, localise } from './language';

/**
 * English text for diplomacy in depth (src/sim/relations.ts): opinion and its causes, improving
 * relations, demands, white peace offers, subjects' autonomy, expeditionary forces, risings,
 * and the faction leader's powers. All FrontWar's own wording.
 */
export const diplomacyText: Record<string, string> = {
  'opinion.title': 'Opinion',
  'opinion.theirs': '{name} thinks of us: {n}',
  'opinion.ours': 'We think of {name}: {n}',
  'opinion.why': 'Opinion runs from −100 to +100. It is the sum of:',
  'opinion.cause.ideology': 'Their government ({detail})',
  'opinion.cause.faction': 'Same faction',
  'opinion.cause.pact': 'Defence pact',
  'opinion.cause.guaranteesUs': 'They promise to defend us',
  'opinion.cause.weGuarantee': 'We promise to defend them',
  'opinion.cause.treaty': 'Non-aggression treaty',
  'opinion.cause.overlord': 'We answer to them',
  'opinion.cause.subject': 'They answer to us',
  'opinion.cause.atWar': 'At war',
  'opinion.cause.threatens': 'They prepare war on us',
  'opinion.cause.occupiesCore': 'They hold our home ground',
  'opinion.cause.rising': 'They back a rising against our government',
  'opinion.cause.embargo': 'They refuse to trade with us',
  'opinion.cause.trade': 'We buy from them',
  'opinion.cause.memory': 'Remembered favours and insults (fades with time)',
  'opinion.none': 'Nothing in particular',
  'opinion.weigh': 'The computer weighs remembered favours and insults, risings, embargoes and trade when it answers your offers and calls to arms.',

  'improve.start': 'Improve relations ({cost} Mandate a day)',
  'improve.stop': 'Stop improving relations',
  'improve.why': 'Each day costs {cost} Mandate and raises what they remember of us by {gain}, up to +{max}. At most {n} {n:country|countries} at once.',

  'demand.title': 'Demand land',
  'demand.pick': 'States you can demand: their land on your border, or your own home ground.',
  'demand.button': 'Demand {n} {n:state|states} ({cost} Mandate)',
  'demand.why': 'They give the land up, or refuse and you get a war goal on them. Raises Alarm by {alarm}%, and they will remember it ({insult}). At most {max} {max:state|states} at once.',

  'peace.offer': 'Offer white peace',
  'peace.offerWhy': 'The war between you ends with no terms: ground held goes back to its owners and a truce follows. They decide; a country winning on the map refuses. Not in a war\'s first {days} {days:day|days}.',
  'peace.waiting': 'Your offer of peace waits for an answer.',
  'peace.offers': 'Peace offered to us',
  'peace.offerLine': '{from} offers a white peace',

  'rising.start': 'Back a rising ({cost} Mandate a day)',
  'rising.stop': 'Stop backing the rising',
  'rising.why': 'Each month support for our ideology there grows by {pop}% and their stability falls by {stab}%. A country at most {maxStab}% stable with a rival ideology at {minPop}% splits in civil war. They will hold it against us ({opinion}).',
  'rising.on': 'We back a rising here.',

  'expedition.title': 'Expeditionary force',
  'expedition.send': 'Lend {n} {n:formation|formations}',
  'expedition.why': 'Formations outside any army serve under {name} until called home or until you no longer fight a common enemy. You may lend {left} more (half your army). Their losses are made good from {name}\'s stores.',
  'expedition.recall': 'Call home ({n})',
  'expedition.lent': '{n} of our formations {n:serves|serve} under {name}.',

  'subject.title': 'Subject',
  'subject.autonomy': 'Autonomy {n}%: {band}',
  'subject.autonomyWhy': 'Autonomy moves {drift}% a day towards {target}%, the sum of:',
  'subject.tribute': 'Pays its overlord {mandate}% of its Mandate gain and {men}% of its men ready for service each week.',
  'subject.free': 'At 100% a subject goes free.',
  'subject.tighten': 'Tighten control ({cost} Mandate)',
  'subject.tightenWhy': 'Autonomy falls by {n}%. They will resent it ({insult}).',
  'subject.integrate': 'Integrate ({cost} Mandate)',
  'subject.integrateWhy': 'A subject with autonomy below {n}% becomes part of us, with its land and people. Its forces are disbanded. Not in wartime.',
  'subject.release': 'Set free',
  'subject.ours': 'We answer to {name}.',
  'autonomy.band.direct': 'ruled directly',
  'autonomy.band.puppet': 'puppet',
  'autonomy.band.protectorate': 'protectorate',
  'autonomy.band.dominion': 'dominion',
  'autonomy.cause.base': 'Every subject wants its own way',
  'autonomy.cause.industry': 'Its industry against its overlord\'s',
  'autonomy.cause.overlordAtWar': 'The overlord is at war and it is not',

  'faction.kick': 'Throw out',
  'faction.kickWhy': 'Costs {cost} Mandate. They will not forget it ({insult}) and must wait before joining a faction again.',
  'faction.handOver': 'Make leader',
  'faction.handOverWhy': 'Hand the leadership of the faction to this member. They will remember the favour (+{n}).',
};

export function dpt(key: string, values: Record<string, string | number> = {}): string {
  return fill(localise(key, diplomacyText[key] ?? key), values);
}
