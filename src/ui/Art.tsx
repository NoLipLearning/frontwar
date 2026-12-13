/**
 * Pictures from public/art (what each came from is listed in public/art/SOURCES.txt).
 * All of them are drawing only: the game reads nothing from them.
 */
import { brief3Or } from './brief3';

const ART = `${import.meta.env.BASE_URL}art/`;

/** Icons by building, resource or national figure ID. Anything without one shows no icon. */
export const ICONS: Record<string, string> = {
  workshop: 'workshop', arsenal: 'arsenal', shipyard: 'shipyard', infrastructure: 'roads', fort: 'fort',
  coastalFort: 'coastal-fort', antiAir: 'anti-air', radar: 'radar', airfield: 'airfield', port: 'port', navalBase: 'naval-base', refinery: 'refinery',
  coal: 'coal', oil: 'oil', fuel: 'fuel', steel: 'steel', aluminium: 'aluminium', chromium: 'chromium', rubber: 'rubber', tungsten: 'tungsten', manpower: 'manpower', mandate: 'mandate', research: 'research',
  stability: 'stability', warSupport: 'war-support', commandPower: 'command-power', convoys: 'convoy', alarm: 'alarm', intel: 'intel',
  experienceArmy: 'experience-army', experienceNavy: 'experience-navy', experienceAir: 'experience-air',
};

/** Icons for support companies, by part ID (public/art/icons/icon-co-*.webp). */
export const COMPANY_ICONS: Record<string, string> = {
  engineers: 'co-engineers', recon: 'co-recon', support_artillery: 'co-support-artillery', logistics: 'co-logistics', anti_air: 'co-anti-air',
  signals: 'co-signals', maintenance: 'co-maintenance', field_hospital: 'co-field-hospital', support_anti_tank: 'co-support-anti-tank', military_police: 'co-military-police',
};

/** Pictures by equipment ID or ship kind. */
export const PICTURES: Record<string, string> = {
  infantry_kit: 'infantry-kit-1', support_kit: 'support-kit', artillery: 'artillery', motor_transport: 'truck',
  light_tank: 'light-tank', medium_tank: 'medium-tank', heavy_tank: 'heavy-tank', fighter: 'fighter',
  close_support: 'close-support', bomber: 'bomber', heavy_fighter: 'heavy-fighter', jet_fighter: 'jet-fighter',
  naval_bomber: 'naval-bomber', transport: 'transport', atomic_bomb: 'atomic-bomb', guided_missile: 'guided-missile',
  destroyer: 'destroyer', submarine: 'submarine', light_cruiser: 'light-cruiser', heavy_cruiser: 'heavy-cruiser',
  battleship: 'battleship', battlecruiser: 'battlecruiser', carrier: 'carrier',
};

/**
 * Pictures by battalion ID: a battalion of its own kind (public/art/units) or the equipment it fights with.
 * A design shows the picture of its most telling battalion (`designPicture`).
 */
export const UNIT_PICTURES: Record<string, string> = {
  infantry: 'equipment/eq-infantry-kit-1', mountaineers: 'units/unit-mountaineers', cavalry: 'units/unit-cavalry', motorised: 'equipment/eq-truck',
  artillery: 'equipment/eq-artillery', motorised_artillery: 'units/unit-motorised-artillery', light_armour: 'equipment/eq-light-tank',
  anti_tank: 'units/unit-anti-tank-gun', paratroopers: 'units/unit-paratroopers', medium_armour: 'equipment/eq-medium-tank',
  heavy_armour: 'equipment/eq-heavy-tank', tank_destroyer: 'units/unit-tank-destroyer', self_propelled_artillery: 'units/unit-self-propelled-artillery',
  marines: 'units/unit-marines', anti_air_guns: 'units/unit-anti-air-gun', armoured_cars: 'units/unit-armoured-car',
  rocket_artillery: 'units/unit-rocket-artillery', sp_anti_air: 'units/unit-sp-anti-air',
};

/** Which battalion gives a design its picture: the first of these it has, else its most numerous. */
const TELLING = ['heavy_armour', 'medium_armour', 'light_armour', 'tank_destroyer', 'sp_anti_air', 'self_propelled_artillery', 'armoured_cars', 'paratroopers', 'marines', 'mountaineers', 'cavalry', 'motorised', 'rocket_artillery', 'motorised_artillery'];

export function designPicture(battalions: Record<string, number>): string {
  const telling = TELLING.find((id) => (battalions[id] ?? 0) > 0);
  if (telling) return telling;
  let best = 'infantry';
  for (const id of Object.keys(battalions).sort()) if ((battalions[id] ?? 0) > (battalions[best] ?? 0)) best = id;
  return best;
}

export function UnitPicture({ id, small = false }: { id: string; small?: boolean }) {
  const file = UNIT_PICTURES[id];
  if (!file) return null;
  return <img className={`equipment-picture${small ? ' small' : ''}`} src={brief3Or([`unit-${id.replace(/_/g, '-')}`], `${ART}${file}.webp`)} alt="" aria-hidden="true" loading="lazy" />;
}

export function CompanyIcon({ id }: { id: string }) {
  const file = COMPANY_ICONS[id];
  if (!file) return null;
  return <img className="art-icon" src={`${ART}icons/icon-${file}.webp`} alt="" aria-hidden="true" />;
}

export function ArtIcon({ id, big = false }: { id: string; big?: boolean }) {
  const file = ICONS[id];
  if (!file) return null;
  return <img className={`art-icon${big ? ' big' : ''}`} src={`${ART}icons/icon-${file}.webp`} alt="" aria-hidden="true" />;
}

export function EquipmentPicture({ id, small = false }: { id: string; small?: boolean }) {
  const file = PICTURES[id];
  if (!file) return null;
  return <img className={`equipment-picture${small ? ' small' : ''}`} src={`${ART}equipment/eq-${file}.webp`} alt="" aria-hidden="true" loading="lazy" />;
}
