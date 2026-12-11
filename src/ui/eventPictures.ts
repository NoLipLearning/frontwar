/**
 * The picture shown at the top of each event card (public/art/events/event-<kind>.webp).
 * Pictures are drawing only; an event not listed here shows the crisis picture.
 */
export type EventPicture = 'air' | 'crisis' | 'diplomacy' | 'election' | 'industry' | 'navy' | 'peace' | 'research' | 'uprising' | 'war';

const BY_KIND: Record<Exclude<EventPicture, 'crisis'>, string[]> = {
  war: ['china_incident', 'barbarossa', 'eastern_poland', 'karelia', 'denmark', 'italy_enters', 'norway', 'low_countries', 'nomonhan', 'khasan', 'hundred_regiments', 'punish_belgrade', 'anglo_iraqi', 'iran_invasion', 'iran_north', 'finland_continuation', 'romania_east', 'hungary_east', 'greek_no', 'franco_thai', 'no_pasaran', 'blue_division', 'germany_usa', 'south_africa_war', 'canada_war', 'australia_war', 'new_zealand_war', 'india_war', 'mexico_war', 'brazil_war', 'turkey_declares', 'argentina_declares', 'international_brigades'],
  navy: ['pearl_harbor', 'montreux', 'destroyers_bases', 'little_ships', 'panay'],
  air: ['spain_aid_deu', 'spain_aid_ita', 'spain_aid_sun'],
  diplomacy: ['munich', 'polish_guarantee', 'pact', 'baltic_ltu', 'baltic_est', 'baltic_lva', 'vienna_award', 'first_vienna_award', 'non_intervention', 'egypt_treaty', 'rome_berlin', 'anti_comintern', 'belgian_neutrality', 'sino_soviet', 'quarantine', 'italy_league', 'easter_agreement', 'franco_german', 'pact_of_steel', 'hatay', 'ireland_neutral', 'swiss_redoubt', 'tripartite', 'indochina_bases', 'hendaye', 'dobruja', 'bulgaria_axis', 'japan_soviet', 'turkish_german', 'atlantic_charter', 'australia_america', 'lend_lease_act', 'stojadinovic_italy', 'bessarabia', 'memel', 'ruthenia', 'polish_ultimatum', 'danzig', 'prague', 'albania', 'anschluss', 'burma_road'],
  election: ['popular_front', 'abdication', 'stalin_constitution', 'metaxas', 'carol_dictatorship', 'ataturk', 'canada_conscription', 'us_draft', 'franco_unity'],
  industry: ['four_year_plan', 'fra_devaluation', 'stakhanov', 'saudi_oil', 'mexican_oil', 'gyor_programme', 'swedish_ore', 'spanish_gold', 'oil_embargo'],
  peace: ['peace_for_our_time', 'moscow_peace'],
  research: [],
  uprising: ['february_26', 'xian_incident', 'great_purge', 'yugoslav_coup', 'iraq_coup', 'quit_india', 'chinese_capital'],
};

const PICTURE: Record<string, EventPicture> = {};
for (const [kind, ids] of Object.entries(BY_KIND)) for (const id of ids) PICTURE[id] = kind as EventPicture;

export function eventPicture(event: string): EventPicture {
  return PICTURE[event] ?? 'crisis';
}

export function eventPictureUrl(event: string): string {
  return `${import.meta.env.BASE_URL}art/events/event-${eventPicture(event)}.webp`;
}
