import type { TechRule } from '../sim';

/** The picture a technology shows: an equipment picture (public/art/equipment) or an icon (public/art/icons). */
export interface TechPicture { kind: 'equipment' | 'icon'; file: string }

const eq = (file: string): TechPicture => ({ kind: 'equipment', file });
const icon = (file: string): TechPicture => ({ kind: 'icon', file });

/** Equipment generations: which picture a generation of a family shows. */
const FAMILY: Record<string, (generation: number) => string> = {
  infantry_kit: (g) => (g <= 1 ? 'infantry-kit-1' : g === 2 ? 'infantry-kit-2' : 'infantry-kit-3'),
  support_kit: () => 'infantry-kit-2',
  artillery: () => 'artillery',
  motor_transport: () => 'truck',
  light_tank: () => 'light-tank',
  medium_tank: () => 'medium-tank',
  heavy_tank: () => 'heavy-tank',
  fighter: () => 'fighter',
  // TODO: heavy_fighter and jet_fighter need their own pictures; they borrow the fighter's until then.
  heavy_fighter: () => 'fighter',
  jet_fighter: () => 'fighter',
  close_support: () => 'close-support',
  bomber: () => 'bomber',
  // TODO: these two need their own pictures; they borrow the bomber's until then.
  naval_bomber: () => 'bomber',
  transport: () => 'bomber',
};

/** Everything else, by the start of its ID (first match wins) or its doctrine path. */
const BY_ID: Array<[string, TechPicture]> = [
  ['destroyer', eq('destroyer')], ['cruiser', eq('cruiser')], ['battleship', eq('battleship')], ['carrier', eq('carrier')],
  ['submarine', eq('submarine')], ['improved_torpedoes', eq('submarine')], ['fire_control', eq('battleship')], ['anti_submarine', eq('destroyer')],
  ['helicopters', eq('close-support')],
  ['winter_equipment', eq('infantry-kit-2')], ['night_fighting', eq('infantry-kit-2')], ['armoured_cars', eq('truck')], ['mobile_anti_air', icon('anti-air')],
  ['tank_destroyers', eq('medium-tank')], ['self_propelled_guns', eq('artillery')],
  ['anti_tank', eq('artillery')], ['heavy_anti_tank', eq('artillery')], ['high_velocity', eq('artillery')], ['rocket_artillery', eq('artillery')],
  ['shaped_charge', eq('infantry-kit-3')], ['field_', eq('infantry-kit-2')],
  ['assembly_lines', icon('arsenal')], ['machine_tools', icon('arsenal')], ['concentrated_industry', icon('arsenal')],
  ['construction', icon('workshop')], ['dispersed_industry', icon('workshop')], ['mining', icon('steel')], ['oil', icon('oil')],
  ['manoeuvre', eq('medium-tank')], ['firepower', eq('artillery')], ['defence_in_depth', icon('fort')], ['mass_levy', icon('manpower')],
  ['battle_line', eq('battleship')], ['carrier_strike', eq('carrier')], ['commerce_raiding', eq('submarine')],
  ['air_superiority', eq('fighter')], ['ground_support', eq('close-support')], ['strategic_air', eq('bomber')],
  ['radar', icon('anti-air')], ['sonar', icon('port')], ['rocketry', icon('anti-air')], ['guided_missiles', icon('anti-air')],
];

const BRANCH: Record<string, TechPicture> = {
  land: eq('medium-tank'), naval: eq('destroyer'), air: eq('fighter'), industry: icon('arsenal'), electronics: icon('research'), doctrine: icon('mandate'),
};

export const branchPicture = (branch: string): TechPicture => BRANCH[branch] ?? icon('research');

export function techPicture(tech: TechRule): TechPicture {
  if (tech.model && FAMILY[tech.model.family]) return eq(FAMILY[tech.model.family]!(tech.model.generation));
  for (const [start, picture] of BY_ID) if (tech.id.startsWith(start)) return picture;
  return branchPicture(tech.branch);
}

export const pictureFile = (p: TechPicture) => (p.kind === 'equipment' ? `equipment/eq-${p.file}.webp` : `icons/icon-${p.file}.webp`);
