import { MILLI, constructionSpeed, conversionCostMilli, economyLedger, type Building, type Command, type ConstructionProject, type GameState } from '../sim';
import { RULES } from '../game/setup';
import { t, type TextKey } from './lang/en';
import { locale } from './lang/language';

/** What the Construction screen can place on the map: a new building, or a factory changed over in place. */
export type BuildTool = Building | 'toArsenal' | 'toWorkshop';
export const CONVERSIONS = ['toArsenal', 'toWorkshop'] as const;

const TO: Partial<Record<BuildTool, 'arsenal' | 'workshop'>> = { toArsenal: 'arsenal', toWorkshop: 'workshop' };

/** What a conversion makes, or undefined for a new building. */
export const convertsTo = (tool: BuildTool) => TO[tool];

/** The order a click on a state gives. */
export function toolOrder(tool: BuildTool, country: string, state: string): Command {
  const to = TO[tool];
  return to ? { type: 'construction.add', country, state, building: to, convert: true } : { type: 'construction.add', country, state, building: tool as Building };
}

export const toolName = (tool: BuildTool): string => t((TO[tool] ? `convert.${tool}` : `building.${tool}`) as TextKey);

/** A building site by name: "Arsenal", or "Workshop into Arsenal". */
export const projectName = (p: Pick<ConstructionProject, 'building' | 'convert'>): string =>
  toolName(p.convert ? (p.building === 'arsenal' ? 'toArsenal' : 'toWorkshop') : p.building);

const work = (milli: number) => (milli / MILLI).toLocaleString(locale(), { maximumFractionDigits: 1 });

/** The work a conversion takes now, as the player reads it. */
export const conversionWork = (state: GameState, player: string, tool: 'toArsenal' | 'toWorkshop'): string => work(conversionCostMilli(state, RULES, player, TO[tool]!));

/** Days a conversion takes with the Workshops free now (or, with none, those that build at all); in one state, with its roads. -1: never. */
export function conversionDays(state: GameState, player: string, tool: 'toArsenal' | 'toWorkshop', region?: string): number {
  const ledger = economyLedger(state, RULES, player);
  const crew = Math.min(RULES.maxWorkshopsPerProject, ledger.idle > 0 ? ledger.idle : ledger.available);
  const roads = region ? (state.states[region]?.infrastructure ?? 0) * RULES.infrastructureSpeedBonusMilli : 0;
  const daily = Math.floor((crew * RULES.workshopOutputDailyMilli * Math.max(0, MILLI + roads + constructionSpeed(state, RULES, player).totalMilli)) / MILLI);
  return daily > 0 ? Math.ceil(conversionCostMilli(state, RULES, player, TO[tool]!) / daily) : -1;
}

/** Why a conversion costs what it does, and what it does. */
export function conversionWhy(state: GameState, player: string, tool: 'toArsenal' | 'toWorkshop', region?: string): string {
  const to = TO[tool]!;
  const base = RULES.conversions?.[to]?.costMilli ?? 0;
  const cost = conversionCostMilli(state, RULES, player, to);
  const law = state.politics?.[player]?.laws.economy;
  const change = base > 0 ? Math.round(((cost - base) * 100) / base) : 0;
  const ledger = economyLedger(state, RULES, player);
  const days = conversionDays(state, player, tool, region);
  const crew = Math.min(RULES.maxWorkshopsPerProject, ledger.idle > 0 ? ledger.idle : ledger.available);
  return [
    t(`convert.what.${tool}` as TextKey),
    t('construct.cost', { work: work(cost), max: RULES.maxWorkshopsPerProject }),
    t('convert.base', { work: work(base), full: work(RULES.buildings[to].costMilli), building: t(`building.${to}`) }),
    change !== 0 && law ? t(change > 0 ? 'convert.lawMore' : 'convert.lawLess', { law: t(`law.${law}` as TextKey), n: Math.abs(change) }) : '',
    days < 0 ? t('construct.never') : ledger.idle > 0 ? t(region ? 'convert.nowHere' : 'construct.now', { days, n: crew }) : t('construct.later', { days, n: crew }),
    t('convert.slot'),
  ].filter(Boolean).join('\n');
}
