import type { TechRule } from '../sim';

/** The picture a technology shows: an equipment picture (public/art/equipment), a battalion (public/art/units) or an icon (public/art/icons). */
export interface TechPicture { kind: 'equipment' | 'icon' | 'unit'; file: string }

const eq = (file: string): TechPicture => ({ kind: 'equipment', file });
const icon = (file: string): TechPicture => ({ kind: 'icon', file });

/** Equipment generations: which picture a generation of a family shows. */
const FAMILY: Record<string, (generation: number) => string> = {
  infantry_kit: (g) => (g <= 1 ? 'infantry-kit-1' : g === 2 ? 'infantry-kit-2' : 'infantry-kit-3'),
  support_kit: () => 'support-kit',
  artillery: () => 'artillery',
  motor_transport: () => 'truck',
  light_tank: () => 'light-tank',
  medium_tank: () => 'medium-tank',
  heavy_tank: () => 'heavy-tank',
  fighter: () => 'fighter',
  heavy_fighter: () => 'heavy-fighter',
  jet_fighter: () => 'jet-fighter',
  close_support: () => 'close-support',
  bomber: () => 'bomber',
  naval_bomber: () => 'naval-bomber',
  transport: () => 'transport',
};

const unit = (file: string): TechPicture => ({ kind: 'unit', file });

/** Everything else, by the start of its ID (first match wins) or its doctrine path. */
const BY_ID: Array<[string, TechPicture]> = [
  ['destroyer', eq('destroyer')], ['cruiser', eq('heavy-cruiser')], ['battleship', eq('battleship')], ['carrier_jets', eq('jet-fighter')], ['carrier', eq('carrier')],
  ['submarine', eq('submarine')], ['improved_torpedoes', eq('submarine')], ['fire_control', eq('battlecruiser')], ['anti_submarine', icon('tech-sonar')],
  ['helicopters', eq('close-support')], ['jet_bomber', eq('jet-fighter')],
  ['winter_equipment', eq('infantry-kit-2')], ['night_fighting', eq('infantry-kit-2')], ['armoured_cars', unit('armoured-car')], ['mobile_anti_air', unit('sp-anti-air')],
  ['tank_destroyers', unit('tank-destroyer')], ['self_propelled_guns', unit('self-propelled-artillery')],
  ['anti_tank', unit('anti-tank-gun')], ['heavy_anti_tank', unit('anti-tank-gun')], ['high_velocity', unit('tank-destroyer')], ['rocket_artillery', unit('rocket-artillery')],
  ['shaped_charge', eq('infantry-kit-3')], ['field_engineers', icon('co-engineers')], ['field_hospitals', icon('co-field-hospital')], ['field_', eq('support-kit')],
  ['assembly_lines', icon('arsenal')], ['machine_tools', icon('arsenal')], ['concentrated_industry', icon('arsenal')],
  ['construction', icon('workshop')], ['dispersed_industry', icon('workshop')], ['mining', icon('steel')], ['oil_refining', icon('refinery')], ['oil', icon('oil')],
  ['manoeuvre', icon('tech-doctrine-land')], ['firepower', icon('tech-doctrine-land')], ['defence_in_depth', icon('tech-doctrine-land')], ['mass_levy', icon('tech-doctrine-land')],
  ['battle_line', icon('tech-doctrine-naval')], ['carrier_strike', icon('tech-doctrine-naval')], ['commerce_raiding', icon('tech-doctrine-naval')],
  ['air_superiority', icon('tech-doctrine-air')], ['ground_support', icon('tech-doctrine-air')], ['strategic_air', icon('tech-doctrine-air')],
  ['radar', icon('radar')], ['sonar', icon('tech-sonar')], ['electronic_warfare', icon('radar')], ['field_radio', icon('co-signals')], ['electrical_engineering', icon('co-signals')],
  ['calculating_machines', icon('tech-computing')], ['computing_machines', icon('tech-computing')], ['electronic_computers', icon('tech-computing')], ['transistors', icon('tech-computing')],
  ['cipher_machines', icon('tech-codebreaking')], ['codebreaking', icon('tech-codebreaking')],
  ['rocketry', icon('tech-rocketry')], ['guided_missiles', eq('guided-missile')],
  ['nuclear_physics', icon('tech-atomic')], ['atomic_research', icon('tech-atomic')], ['atomic_bomb', eq('atomic-bomb')],
];

const BRANCH: Record<string, TechPicture> = {
  land: eq('medium-tank'), naval: eq('destroyer'), air: eq('fighter'), industry: icon('arsenal'), electronics: icon('radar'), doctrine: icon('tech-doctrine-land'),
};

export const branchPicture = (branch: string): TechPicture => BRANCH[branch] ?? icon('research');

export function techPicture(tech: TechRule): TechPicture {
  if (tech.model && FAMILY[tech.model.family]) return eq(FAMILY[tech.model.family]!(tech.model.generation));
  for (const [start, picture] of BY_ID) if (tech.id.startsWith(start)) return picture;
  return branchPicture(tech.branch);
}

export const pictureFile = (p: TechPicture) => (p.kind === 'equipment' ? `equipment/eq-${p.file}.webp` : p.kind === 'unit' ? `units/unit-${p.file}.webp` : `icons/icon-${p.file}.webp`);
