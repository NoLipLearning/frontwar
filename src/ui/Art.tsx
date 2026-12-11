/**
 * Pictures from public/art (what each came from is listed in public/art/SOURCES.txt).
 * All of them are drawing only: the game reads nothing from them.
 */
const ART = `${import.meta.env.BASE_URL}art/`;

/** Icons by building or resource ID. A building or resource without one shows no icon. */
export const ICONS: Record<string, string> = {
  workshop: 'workshop', arsenal: 'arsenal', shipyard: 'shipyard', infrastructure: 'roads', fort: 'fort',
  coastalFort: 'fort', antiAir: 'anti-air', radar: 'research', airfield: 'airfield', port: 'port', navalBase: 'port', refinery: 'oil',
  coal: 'coal', oil: 'oil', steel: 'steel', aluminium: 'aluminium', chromium: 'chromium', rubber: 'rubber', tungsten: 'tungsten', manpower: 'manpower', mandate: 'mandate', research: 'research',
};

/** Pictures by equipment ID or ship kind. */
export const PICTURES: Record<string, string> = {
  infantry_kit: 'infantry-kit-1', support_kit: 'infantry-kit-2', artillery: 'artillery', motor_transport: 'truck',
  light_tank: 'light-tank', medium_tank: 'medium-tank', heavy_tank: 'heavy-tank', fighter: 'fighter',
  close_support: 'close-support', bomber: 'bomber',
  // TODO: heavy_fighter and jet_fighter need their own pictures; they borrow the fighter's until then.
  heavy_fighter: 'fighter', jet_fighter: 'fighter',
  // TODO: naval_bomber and transport need their own pictures; they borrow the bomber's until then.
  naval_bomber: 'bomber', transport: 'bomber', destroyer: 'destroyer', submarine: 'submarine',
  light_cruiser: 'cruiser', heavy_cruiser: 'cruiser', battleship: 'battleship', battlecruiser: 'battleship', carrier: 'carrier',
};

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
