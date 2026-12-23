/**
 * The picture shown at the top of each event card (public/art/events/event-<kind>.webp).
 * Pictures are drawing only; an event not listed here shows the crisis picture.
 */
import { brief3Or } from './brief3';

export type EventPicture = 'air' | 'crisis' | 'diplomacy' | 'election' | 'industry' | 'navy' | 'peace' | 'research' | 'uprising' | 'war'
  | 'air-raid' | 'atomic' | 'desert-front' | 'evacuation' | 'landing' | 'mobilisation' | 'occupation' | 'pacific' | 'partisans' | 'purge' | 'surrender' | 'winter-front';

const BY_KIND: Record<Exclude<EventPicture, 'crisis'>, string[]> = {
  war: ['china_incident', 'barbarossa', 'italy_enters', 'nomonhan', 'khasan', 'greek_no', 'franco_thai', 'no_pasaran', 'germany_usa', 'south_africa_war', 'canada_war', 'australia_war', 'new_zealand_war', 'india_war', 'mexico_war', 'brazil_war', 'turkey_declares', 'argentina_declares', 'romania_east', 'hungary_east', 'low_countries'],
  mobilisation: ['rhineland', 'warnings_from_the_border', 'high_command_1938', 'us_draft', 'canada_conscription', 'militia_columns', 'international_brigades', 'blue_division'],
  occupation: ['anschluss', 'prague', 'memel', 'albania', 'albania_terms', 'eastern_poland', 'baltic_ltu', 'baltic_est', 'baltic_lva', 'bessarabia', 'ruthenia', 'denmark', 'iran_north', 'indochina_bases'],
  landing: ['norway', 'army_of_africa'],
  evacuation: ['little_ships', 'chinese_capital'],
  'winter-front': ['karelia', 'finland_continuation'],
  'desert-front': ['anglo_iraqi', 'iran_invasion'],
  'air-raid': ['punish_belgrade'],
  partisans: ['hundred_regiments'],
  purge: ['great_purge', 'secret_police_chief'],
  pacific: ['pearl_harbor'],
  surrender: ['moscow_peace', 'italy_armistice', 'fra_armistice', 'romania_exit', 'finland_exit', 'bulgaria_exit'],
  atomic: [],
  navy: ['montreux', 'destroyers_bases', 'panay'],
  air: ['ten_thousand_planes', 'spain_aid_deu', 'spain_aid_ita', 'spain_aid_sun'],
  diplomacy: ['munich', 'polish_guarantee', 'pact', 'vienna_award', 'first_vienna_award', 'non_intervention', 'egypt_treaty', 'rome_berlin', 'anti_comintern', 'belgian_neutrality', 'sino_soviet', 'quarantine', 'italy_league', 'easter_agreement', 'franco_german', 'pact_of_steel', 'hatay', 'ireland_neutral', 'swiss_redoubt', 'tripartite', 'hendaye', 'dobruja', 'bulgaria_axis', 'japan_soviet', 'turkish_german', 'atlantic_charter', 'australia_america', 'lend_lease_act', 'stojadinovic_italy', 'polish_ultimatum', 'danzig', 'burma_road'],
  election: ['popular_front', 'supreme_court', 'burning_concern', 'abdication', 'stalin_constitution', 'metaxas', 'carol_dictatorship', 'ataturk', 'franco_unity'],
  industry: ['four_year_plan', 'state_steelworks', 'fra_devaluation', 'stakhanov', 'saudi_oil', 'mexican_oil', 'gyor_programme', 'swedish_ore', 'otto_programme', 'otto_programme_done', 'spanish_gold', 'oil_embargo'],
  peace: ['peace_for_our_time'],
  research: [],
  uprising: ['february_26', 'xian_incident', 'yugoslav_coup', 'iraq_coup', 'quit_india'],
};

const PICTURE: Record<string, EventPicture> = {};
for (const [kind, ids] of Object.entries(BY_KIND)) for (const id of ids) PICTURE[id] = kind as EventPicture;

export function eventPicture(event: string): EventPicture {
  return PICTURE[event] ?? 'crisis';
}

export function eventPictureUrl(event: string): string {
  return brief3Or([`event-${event}`], `${import.meta.env.BASE_URL}art/events/event-${eventPicture(event)}.webp`);
}

/** A decision's icon: its own picture when it has been made, else the event picture of its kind. */
export function decisionPictureUrl(id: string): string {
  return brief3Or([`decision-${id}`], `${import.meta.env.BASE_URL}art/events/event-${eventPicture(id)}.webp`);
}
