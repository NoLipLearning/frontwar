import { MILLI, armyOfUnits, convertible, estimate, fleetSize, formationRule, freeSlots, stateSlots, hoursToArrive, sortedIds, supplyCapacityMilli, supplyKey, weatherOf, type Building, type GameState, type IntelRules, type LandData, type SupplyLine, type WorldMap } from '../sim';
import { armyName, generalName } from './ArmiesPanel';
import { duration, unitName } from './ArmyPanel';
import { showEstimate } from './IntelPanel';
import { en, t, type TextKey } from './lang/en';
import { locale } from './lang/language';
import type { MapHover } from './map/MapCanvas';
import { countryName } from './names';
import { RULES } from '../game/setup';
import { convertsTo, toolName, toolOrder, type BuildTool } from './buildTool';
import { checkOrder } from './refusals';

/**
 * The words of the map's hover cards: what a state is and holds, who stands in a province, and
 * whose ships are in a sea zone. One line per row; "# " starts a heading and a tab puts a value
 * on the right (HoverCardBox in HoverCard.tsx). Foreign numbers go through the player's
 * intelligence exactly as the counters on the map do.
 */
export interface TipContext {
  /** The building the construction tool holds, or ''. */
  build?: BuildTool | '';
  state: GameState;
  land: LandData | undefined;
  world: WorldMap;
  player: string;
  intel: IntelRules;
  /** The player's supply table, when worked out. */
  supply: Map<string, SupplyLine> | undefined;
  /** True where the player's formations stand next to a province and so count what is there. */
  inContact: (province: number) => boolean;
  /** The player's intel level on a country's army or navy, 0 to 100. */
  level: (country: string, field: 'army' | 'navy') => number;
  /** True when that level is too low to count them from afar. */
  blurred: (country: string, field: 'army' | 'navy') => boolean;
  /** Sea zones where the player has ships of their own. */
  ownSeas: ReadonlySet<number>;
  /** Provinces being fought over. */
  battles: ReadonlySet<number>;
}

const row = (name: string, value: string | number) => `${name}\t${value}`;
const big = (n: number) => (n >= 1_000_000 ? t('people.inMillions', { n: (n / 1_000_000).toFixed(2) }) : n.toLocaleString(locale()));
const resourceName = (id: string) => (`resource.${id}` in en ? t(`resource.${id}` as TextKey) : id);
/** At most this many formations are listed one by one; the rest are counted. */
const LISTED = 8;

export function mapTip(target: MapHover, ctx: TipContext): string {
  return target.kind === 'state' ? stateTip(target.province, ctx) : target.kind === 'units' ? unitsTip(target.province, ctx) : seaTip(target.sea, ctx);
}

function stateTip(provinceId: number, { state, land, world, player, supply, build }: TipContext): string {
  const province = world.provinces[provinceId - 1];
  if (!province) return '';
  const place = world.states.find((s) => s.id === province.state);
  const region = state.states[province.state];
  if (!place) return '';
  const lines = [`# ${place.name}`];
  const owner = region ? state.countries[region.owner] : undefined;
  if (owner) lines.push(row(t('state.owner'), countryName(state, owner.id)));
  // With the build tool armed, room comes first.
  if (build && land && region?.owner === player) {
    const check = checkOrder(state, toolOrder(build, player, region.id), RULES, land);
    const to = convertsTo(build);
    const free = to ? t('convert.left', { n: convertible(state, RULES, region.id, to) }) : RULES.buildings[build as Building].usesSlot ? t('construct.room', { free: Math.max(0, freeSlots(state, region.id)), slots: stateSlots(state, region.id) }) : '';
    if (free) lines.push(free);
    lines.push(check.ok ? t('construct.clickToBuild', { building: toolName(build) }) : check.reason);
  }
  const holder = state.countries[state.control[provinceId] ?? ''];
  if (holder && holder !== owner) lines.push(row(t('province.occupied'), countryName(state, holder.id)));
  lines.push(row(t('province.terrain'), t(`terrain.${province.terrain}`)));
  if (land?.terrainRules.weather) {
    const sky = weatherOf(state, land, provinceId);
    lines.push(row(t('province.weather'), t(`weather.${sky}`)));
    if (sky !== 'clear') {
      const effect = land.terrainRules.weather.effects[sky];
      lines.push(row(t('maptip.weatherMarch'), t('maptip.longer', { n: effect.movementCostMilli / 10 })), row(t('maptip.weatherAttack'), `${effect.attackMilli > 0 ? '+' : '−'}${Math.abs(effect.attackMilli) / 10}%`));
    }
  }
  if (!region) return lines.join('\n');
  lines.push(row(t('people.label'), big(region.population)));
  const built: [TextKey, number][] = [['state.workshops', region.workshops], ['state.arsenals', region.arsenals], ['state.shipyards', region.shipyards ?? 0], ['state.forts', region.forts ?? 0], ['state.antiAir', region.antiAir ?? 0], ['state.coastalForts', region.coastalForts ?? 0], ['state.radar', region.radar ?? 0], ['state.refineries', region.refineries ?? 0]];
  for (const [key, n] of built) if (n > 0) lines.push(row(t(key), n));
  lines.push(row(t('state.infrastructure'), region.infrastructure));
  if (state.airfields[region.id]) lines.push(row(t('maptip.airfield'), state.airfields[region.id]!));
  lines.push(row(t('state.slots'), t('state.slotsValue', { used: region.slots - freeSlots(state, region.id), slots: region.slots })));
  for (const r of Object.keys(region.resources).sort()) if (region.resources[r]! > 0) lines.push(row(resourceName(r), region.resources[r]!.toLocaleString(locale())));
  if (region.bombedMilli) lines.push(row(t('state.bombed'), `−${Math.round(region.bombedMilli / 10)}%`));
  const occupied = state.occupation[region.id];
  if (occupied) lines.push(row(t('maptip.resistance'), `${Math.round(occupied.resistanceMilli / 10)}%`), row(t('maptip.compliance'), `${Math.round(occupied.complianceMilli / 10)}%`));
  if (land) {
    const line = supply?.get(supplyKey(player, region.id));
    const room = supplyCapacityMilli(state, land, player, region.id) / MILLI;
    lines.push(`# ${t('maptip.supply')}`);
    lines.push(row(t('maptip.supplyRoom'), room.toLocaleString(locale(), { maximumFractionDigits: 1 })));
    if (line) {
      lines.push(row(t('maptip.supplyHere'), line.formations), row(t('maptip.supplyNeed'), (line.demandMilli / MILLI).toLocaleString(locale(), { maximumFractionDigits: 1 })), row(t('maptip.supplyMet'), `${Math.floor(line.supplyMilli / 10)}%`));
      if (line.link !== 'land' || line.pocket || line.beachhead) lines.push(t(line.pocket ? 'maptip.link.pocket' : line.beachhead ? 'maptip.link.beachhead' : line.link === 'sea' ? 'maptip.link.sea' : 'maptip.link.none', { share: Math.floor(line.linkMilli / 10), convoys: line.convoys }));
    }
  }
  lines.push(t('maptip.clickState'));
  return lines.join('\n');
}

function unitsTip(provinceId: number, ctx: TipContext): string {
  const { state, land, world, player, intel, supply } = ctx;
  const province = world.provinces[provinceId - 1];
  if (!province || !land) return '';
  const place = world.states.find((s) => s.id === province.state)?.name ?? '';
  const all = sortedIds(state.units).map((id) => state.units[id]!).filter((u) => u.province === provinceId);
  if (all.length === 0) return '';
  const lines = [`# ${t('maptip.unitsIn', { place })}`];
  if (ctx.battles.has(provinceId)) lines.push(t('maptip.battle'));
  const armies = armyOfUnits(state);
  const owners = [...new Set(all.map((u) => u.owner))].sort((a, b) => (a === player ? -1 : b === player ? 1 : a < b ? -1 : 1));
  for (const owner of owners) {
    const theirs = all.filter((u) => u.owner === owner);
    const name = countryName(state, owner);
    // Far from the player's own formations, a foreign army is only as well counted as intelligence allows.
    if (owner !== player && !ctx.inContact(provinceId) && ctx.blurred(owner, 'army')) {
      const level = ctx.level(owner, 'army');
      lines.push(t('intel.foreignHere', { name, n: showEstimate(estimate(intel, theirs.length, level, `${player}|${owner}|here${provinceId}`, state.hour)) }), t('maptip.intelWhy', { level }));
      continue;
    }
    lines.push(`# ${t('maptip.owner', { name, n: theirs.length })}`);
    for (const u of theirs.slice(0, LISTED)) lines.push(row(unitName(state, u), t('maptip.unitState', { org: Math.round(u.organisationMilli / 10), strength: Math.round(u.strengthMilli / 10) })));
    if (theirs.length > LISTED) lines.push(t('maptip.more', { n: theirs.length - LISTED }));
    const men = theirs.reduce((n, u) => n + Math.floor(((formationRule(state, land, u.formation)?.men ?? 0) * u.strengthMilli) / MILLI), 0);
    lines.push(row(t('maptip.men'), men.toLocaleString(locale())));
    if (owner !== player) continue;
    const inArmies = [...new Set(theirs.map((u) => armies.get(u.id)).filter((a) => a !== undefined))];
    for (const army of inArmies) lines.push(row(armyName(army!), generalName(army!)));
    const line = supply?.get(supplyKey(player, province.state));
    if (line) lines.push(row(t('maptip.supplyMet'), `${Math.floor(line.supplyMilli / 10)}%`));
    const marching = theirs.filter((u) => u.path.length > 0);
    if (marching.length > 0) {
      const first = marching[0]!;
      const to = world.provinces[first.path[first.path.length - 1]! - 1];
      lines.push(t('maptip.marching', { n: marching.length, place: world.states.find((s) => s.id === to?.state)?.name ?? '', time: duration(hoursToArrive(land, first, state)) }));
    }
  }
  lines.push(t('maptip.clickUnits'));
  return lines.join('\n');
}

function seaTip(seaId: number, { state, world, player, intel, level, blurred, ownSeas }: TipContext): string {
  const sea = world.seas[seaId - 1];
  if (!sea) return '';
  const lines = [`# ${sea.name}`];
  const ships = new Map<string, number>();
  for (const id of sortedIds(state.fleets)) {
    const fleet = state.fleets[id]!;
    if (fleet.sea === seaId) ships.set(fleet.owner, (ships.get(fleet.owner) ?? 0) + fleetSize(fleet));
  }
  const owners = [...ships.keys()].sort((a, b) => (a === player ? -1 : b === player ? 1 : a < b ? -1 : 1));
  if (owners.length === 0) lines.push(t('maptip.noShips'));
  for (const owner of owners) {
    const name = countryName(state, owner);
    const hidden = owner !== player && !ownSeas.has(seaId) && blurred(owner, 'navy');
    lines.push(row(name, hidden ? t('maptip.ships', { n: showEstimate(estimate(intel, ships.get(owner)!, level(owner, 'navy'), `${player}|${owner}|sea${seaId}`, state.hour)) }) : t('maptip.ships', { n: ships.get(owner)! })));
  }
  const mines = state.mines?.[`${seaId}|${player}`] ?? 0;
  if (mines > 0) lines.push(row(t('maptip.mines'), mines.toLocaleString(locale())));
  lines.push(t('maptip.clickSea'));
  return lines.join('\n');
}
