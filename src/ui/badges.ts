/**
 * Badges for Agenda goals (public/art/agenda/goal-*.webp) and Conditions (public/art/conditions/cond-*.webp).
 * Pictures are drawing only. A goal shows the badge of its name when the name says what it is about
 * (a navy, oil, neutrality ...), else the badge of its first telling reward; a Condition likewise by its
 * name, else by the modifier it moves most.
 */

import { brief3Or } from './brief3';

const ART = `${import.meta.env.BASE_URL}art/`;

export const GOAL_BADGES = [
  'air', 'airfield', 'annex', 'army', 'arsenal', 'artillery', 'bombers', 'coal', 'colonies', 'command', 'convoys', 'demand', 'diplomacy',
  'faction', 'fortify', 'generic', 'guarantee', 'ideology-authoritarian', 'ideology-communist', 'ideology-democratic', 'ideology-fascist',
  'industry', 'intel', 'mandate', 'manpower', 'navy', 'neutrality', 'oil', 'propaganda', 'rare-metals', 'research-slot', 'research', 'roads',
  'rubber', 'shipyard', 'stability', 'steel', 'submarines', 'tanks', 'trade', 'treaty', 'volunteers', 'war-goal', 'war-support',
] as const;
export type GoalBadge = (typeof GOAL_BADGES)[number];

export const CONDITION_BADGES = [
  'air-minded', 'alliance', 'attack', 'civilian-needs', 'colonial', 'construction', 'defence', 'depression', 'fortress', 'generic', 'guerrilla',
  'isolation', 'mobilisation', 'national-unity', 'naval-tradition', 'neutrality', 'officers', 'politics', 'production', 'purge', 'rearmament',
  'reform', 'scarcity', 'surrender', 'turmoil', 'unrest',
] as const;
export type ConditionBadge = (typeof CONDITION_BADGES)[number];

/** Words in a goal's ID that say plainly what it is about, checked in this order. */
const GOAL_WORDS: Array<[RegExp, GoalBadge]> = [
  [/neutral|non_belligerence|balance|own_course|watchful|cash_and_carry/, 'neutrality'],
  [/torpedo_bomber|bomber/, 'bombers'],
  [/air|aviation|fighter|radar/, 'air'],
  [/carrier|big_ships|naval|navy|fleet|shipbuilding|two_ocean/, 'navy'],
  [/merchant|convoy|our_sea|northern_sea_route/, 'convoys'],
  [/armour|tank|mechanise|motorised|fast_divisions|mobile_corps/, 'tanks'],
  [/artillery/, 'artillery'],
  [/fort|line$|_line_|wall|redoubt|works$|coast|straits|river_defences|home_guard/, 'fortify'],
  [/oil|fuel|refiner/, 'oil'],
  [/rubber/, 'rubber'],
  [/steel|magnitka|karabuk|resita|csepel/, 'steel'],
  [/coal|zonguldak/, 'coal'],
  [/mineral|mines|bauxite|nickel|resources/, 'rare-metals'],
  [/rail|road|motorway/, 'roads'],
  [/shipyard|gdynia/, 'shipyard'],
  [/colonial|empire|africa|ethiopia|fourth_shore|develop_empire/, 'colonies'],
  [/volunteer|expeditionary|spanish_intervention|foreign_help|soviet_advisers|lend_lease/, 'volunteers'],
  [/purge|crush/, 'stability'],
  [/propaganda|new_life|youth|home_front/, 'propaganda'],
  [/trade|markets|barter|credits|good_neighbour|tobacco|dairy/, 'trade'],
  [/officer|generals|command|cabinet|academy/, 'command'],
  [/appeasement|detente|stresa|entente|italian_accord|friendship|ties/, 'diplomacy'],
  [/first_strike|revise_by_force|strike_/, 'war-goal'],
  [/guerrilla/, 'manpower'],
  [/war_footing|total_war|mobilis|nation_at_war/, 'war-support'],
  [/munitions|war_economy/, 'arsenal'],
  [/parliament/, 'ideology-democratic'],
  [/colonels|single_party|legionary|kings_rule|tsar_rule|regime|army_in_command/, 'ideology-authoritarian'],
  [/popular_front|united_front/, 'ideology-communist'],
  [/national_union|national_unity|currency|recovery|autarky|shock_workers/, 'stability'],
];

const EQUIPMENT_BADGE: Record<string, GoalBadge> = {
  infantry_kit: 'army', support_kit: 'army', motor_transport: 'army', artillery: 'artillery',
  light_tank: 'tanks', medium_tank: 'tanks', heavy_tank: 'tanks',
  fighter: 'air', heavy_fighter: 'air', jet_fighter: 'air', close_support: 'air', transport: 'air',
  bomber: 'bombers', naval_bomber: 'bombers', atomic_bomb: 'research', guided_missile: 'research',
};

const BUILDING_BADGE: Record<string, GoalBadge> = {
  workshop: 'industry', arsenal: 'arsenal', shipyard: 'shipyard', infrastructure: 'roads', fort: 'fortify', coastalFort: 'fortify',
  antiAir: 'fortify', radar: 'air', airfield: 'airfield', port: 'navy', navalBase: 'navy', refinery: 'oil',
};

const RESOURCE_BADGE: Record<string, GoalBadge> = { steel: 'steel', coal: 'coal', oil: 'oil', rubber: 'rubber', aluminium: 'rare-metals', tungsten: 'rare-metals', chromium: 'rare-metals' };

const BRANCH_BADGE: Record<string, GoalBadge> = { land: 'army', naval: 'navy', air: 'air', industry: 'industry', electronics: 'research', doctrine: 'command' };

interface GoalLike {
  id: string;
  effects: ReadonlyArray<{ type: string }>;
}

type Effect = { type: string } & Record<string, unknown>;

function effectBadge(e: Effect): GoalBadge | undefined {
  switch (e.type) {
    case 'equipment': return EQUIPMENT_BADGE[e.equipment as string];
    case 'build': return BUILDING_BADGE[e.building as string];
    case 'resource': return RESOURCE_BADGE[e.resource as string];
    case 'infrastructureIn': return 'roads';
    case 'researchBonus': return BRANCH_BADGE[e.branch as string] ?? 'research';
    case 'researchSlot': return 'research-slot';
    case 'popularity': return `ideology-${e.ideology as string}` as GoalBadge;
    case 'annex': return 'annex';
    case 'demand': return 'demand';
    case 'warGoal': return 'war-goal';
    case 'joinFactionOf': return 'faction';
    case 'leaveFaction': return 'neutrality';
    case 'guarantee': return 'guarantee';
    case 'treaty': return 'treaty';
    case 'give': return 'volunteers';
    case 'raise': return 'manpower';
    case 'command': return 'command';
    case 'convoys': return 'convoys';
    case 'slots': return 'industry';
    case 'warSupport': return 'war-support';
    case 'stability': case 'endCondition': return 'stability';
    case 'mandate': return 'mandate';
    case 'alarm': return 'propaganda';
    default: return undefined;
  }
}

/** Rewards that say most about a goal come first: what it gains abroad, then what it builds, then the rest. */
const RANK = ['annex', 'demand', 'warGoal', 'joinFactionOf', 'leaveFaction', 'guarantee', 'treaty', 'popularity', 'researchSlot', 'build', 'equipment', 'resource', 'raise', 'give', 'researchBonus', 'convoys', 'slots', 'command', 'warSupport', 'stability', 'endCondition', 'mandate', 'alarm'];

export function goalBadge(goal: GoalLike): GoalBadge {
  const name = goal.id.replace(/^[a-z]+_/, '');
  for (const [words, badge] of GOAL_WORDS) if (words.test(name)) return badge;
  const effects = (goal.effects as Effect[]).slice().sort((a, b) => rank(a.type) - rank(b.type));
  for (const e of effects) {
    const badge = effectBadge(e);
    if (badge && (GOAL_BADGES as readonly string[]).includes(badge)) return badge;
  }
  return 'generic';
}

const rank = (type: string) => {
  const i = RANK.indexOf(type);
  return i < 0 ? RANK.length : i;
};

/** Words in a Condition's ID that say what it is, checked in this order. */
const CONDITION_WORDS: Array<[RegExp, ConditionBadge]> = [
  [/neutral|own_course/, 'neutrality'],
  [/purge|purged/, 'purge'],
  [/guerrilla|protracted/, 'guerrilla'],
  [/fortif|wall|works|garrison|redoubt/, 'fortress'],
  [/air|training_scheme/, 'air-minded'],
  [/naval/, 'naval-tradition'],
  [/officer|academy|spared|command|military_cabinet|colonels/, 'officers'],
  [/united|unity|union|coalition|patriotic|national_association|fourth_august|home_guard|defiance/, 'national-unity'],
  [/popular_front|parliament|party_government|constitutional|reform|recovery|rebuilt|new_state|royal|legion|single_party/, 'reform'],
  [/total|war_footing|mobilis|home_front|field_force|popular_army|total_effort/, 'mobilisation'],
  [/rearm|munitions|arsenal|war_production|war_economy|shadow|modernisation/, 'rearmament'],
  [/autarky|grain|currency|cheap_franc/, 'scarcity'],
  [/peace_dividend/, 'civilian-needs'],
  [/defensive/, 'defence'],
  [/doctrine|armoured|deep_operations|first_strike|combat_experience|veteran|trained|mobile_army|parallel_war/, 'attack'],
  [/trade|markets|exports|tobacco|food|agreement/, 'alliance'],
];

const MODIFIER_BADGE: Record<string, ConditionBadge> = {
  constructionSpeedMilli: 'construction', defenceMilli: 'defence', productionOutputMilli: 'production',
  dailyMandateMilli: 'politics', attackMilli: 'attack', civilianNeedsMilli: 'civilian-needs',
};

export function conditionBadge(id: string, modifiers: Record<string, number | undefined>): ConditionBadge {
  const name = id.replace(/^[a-z]+_/, '');
  for (const [words, badge] of CONDITION_WORDS) if (words.test(name)) return badge;
  let best: [string, number] | null = null;
  for (const key of Object.keys(modifiers).sort()) {
    const v = Math.abs(modifiers[key] ?? 0) * (key === 'dailyMandateMilli' ? 1 : 10);
    if (!best || v > best[1]) best = [key, v];
  }
  if (best) {
    const v = modifiers[best[0]] ?? 0;
    // A Condition that mostly costs (less output, slower building, dearer civilian needs) reads as hard times.
    if ((v < 0 && best[0] !== 'civilianNeedsMilli') || (v > 0 && best[0] === 'civilianNeedsMilli' && Object.values(modifiers).every((m) => (m ?? 0) >= 0))) {
      return best[0] === 'civilianNeedsMilli' ? 'civilian-needs' : best[0] === 'dailyMandateMilli' ? 'turmoil' : 'depression';
    }
    return MODIFIER_BADGE[best[0]] ?? 'generic';
  }
  return 'generic';
}

export const goalBadgeUrl = (b: GoalBadge) => `${ART}agenda/goal-${b}.webp`;
export const conditionBadgeUrl = (b: ConditionBadge) => `${ART}conditions/cond-${b}.webp`;

/** A goal's own picture (art brief 3) when it has been made, else the badge picked for it above. */
export const goalPictureUrl = (goal: GoalLike) => brief3Or([`goal-${goal.id}`], goalBadgeUrl(goalBadge(goal)));
/** A Condition's own picture when it has been made, else its badge. */
export const conditionPictureUrl = (id: string, modifiers: Record<string, number | undefined>) => brief3Or([`cond-${id}`], conditionBadgeUrl(conditionBadge(id, modifiers)));
