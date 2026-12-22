import { convertible, dateFromHour, factionOf, freeSlots, weatherAt, type Building, type EconomyRules, type GameState, type IntelReport, type LandData } from '../sim';
import { RULES } from '../game/setup';
import type { MapMode } from './map/renderer';
import { convertsTo, toolOrder, type BuildTool } from './buildTool';
import { checkOrder } from './refusals';

/**
 * Map modes coloured state by state from the game, gathered in one place: what each shows, the
 * colour of every state, and the legend. Steps of a quantity use one colour-blind safe ramp
 * (dark blue to yellow, readable in every common colour blindness and in greyscale), and every
 * legend names its colours in words, so no mode depends on colour alone.
 */

export type Rgb = [number, number, number];

/** Dark blue to yellow in six steps (after the "cividis" ramp made for colour-blind readers). */
export const RAMP: Rgb[] = [
  [0, 34, 78],
  [58, 72, 107],
  [112, 113, 115],
  [149, 145, 117],
  [203, 186, 105],
  [253, 231, 55],
];
export const NONE: Rgb = [70, 70, 66];
export const OWN: Rgb = [150, 150, 150];

const step = (n: number, max: number): Rgb => (n <= 0 ? NONE : RAMP[Math.min(RAMP.length - 1, Math.max(0, Math.round((n / max) * (RAMP.length - 1))))]!);

/** Raw materials, each its own colour (chosen apart in lightness as well as hue). */
export const RESOURCE_COLOURS: Record<string, Rgb> = {
  coal: [150, 100, 60], steel: [86, 180, 233], oil: [240, 228, 66],
  aluminium: [0, 158, 115], rubber: [213, 94, 0], tungsten: [0, 114, 178], chromium: [230, 159, 0],
  other: [204, 121, 167],
};

/** Faction colours, in the order factions were founded (Okabe and Ito's colour-blind safe set). */
const FACTION_COLOURS: Rgb[] = [[0, 114, 178], [213, 94, 0], [0, 158, 115], [204, 121, 167], [240, 228, 66], [86, 180, 233]];

export interface ModeContext {
  state: GameState;
  land?: LandData;
  player: string;
  /** The player's intelligence report on a country (undefined for the player's own). */
  intelOn: (country: string) => IntelReport | undefined;
}

export interface LegendRow {
  colour: Rgb;
  /** A text key with its values, or plain words. */
  label: string;
}

export interface StateMode {
  /** The colour of one state. */
  colour: (stateId: string, ctx: ModeContext) => Rgb;
  /** The legend, already in words. */
  legend: (ctx: ModeContext, text: (key: string, values?: Record<string, string | number>) => string) => LegendRow[];
}

const ramp = (labels: string[]): LegendRow[] => labels.map((label, i) => ({ colour: i === 0 ? NONE : RAMP[Math.min(RAMP.length - 1, Math.round((i / (labels.length - 1)) * (RAMP.length - 1)))]!, label }));

/**
 * The most valuable raw material a state yields, or '' for none: tonnes a year weighed by what a
 * Workshop buys of each (a tonne of tungsten ore is worth far more than a tonne of coal).
 */
export function mainResource(state: GameState, stateId: string): string {
  const r = state.states[stateId]?.resources ?? {};
  let best = '', most = 0;
  for (const k of Object.keys(r).sort()) {
    const value = (r[k]! * (RULES.resources[k]?.tonnesPerUnit ?? 1000)) / (RULES.trade?.tonnesPerWorkshop[k] ?? 1000);
    if (value > most) { best = k; most = value; }
  }
  return best;
}

export const STATE_MODES: Partial<Record<MapMode, StateMode>> = {
  resources: {
    colour: (id, { state }) => {
      const r = mainResource(state, id);
      return r === '' ? NONE : RESOURCE_COLOURS[r] ?? RESOURCE_COLOURS.other!;
    },
    legend: (_c, text) => [
      ...Object.keys(RESOURCE_COLOURS).filter((k) => k !== 'other').map((k) => ({ colour: RESOURCE_COLOURS[k]!, label: text(`resource.${k}`) })),
      { colour: NONE, label: text('mode.none') },
    ],
  },
  infrastructure: {
    colour: (id, { state }) => step(state.states[id]?.infrastructure ?? 0, 5),
    legend: (_c, text) => ramp([0, 1, 2, 3, 4, 5].map((n) => text('mode.level', { n }))),
  },
  air: {
    colour: (id, { state }) => step(state.airfields[id] ?? 0, 10),
    legend: (_c, text) => ramp([text('mode.noAirfield'), text('mode.level', { n: '1-3' }), text('mode.level', { n: '4-6' }), text('mode.level', { n: '7-10' })]),
  },
  naval: {
    colour: (id, { state, land }) => {
      let best = 0;
      for (const p of land?.provincesOfState[id] ?? []) best = Math.max(best, state.navalBases[p] ?? 0);
      return step(best, 10);
    },
    legend: (_c, text) => ramp([text('mode.noBase'), text('mode.level', { n: '1-3' }), text('mode.level', { n: '4-6' }), text('mode.level', { n: '7-10' })]),
  },
  occupation: {
    colour: (id, { state }) => {
      const o = state.occupation[id];
      if (!o) return NONE;
      return step(Math.max(1, o.resistanceMilli), 1000);
    },
    legend: (_c, text) => ramp([text('mode.notOccupied'), text('mode.resistanceLow'), text('mode.resistanceSome'), text('mode.resistanceHigh')]),
  },
  factions: {
    colour: (id, { state }) => {
      const owner = state.states[id]?.owner ?? '';
      const f = factionOf(state, owner);
      if (!f) return NONE;
      const order = Object.keys(state.diplomacy.factions).sort();
      return FACTION_COLOURS[order.indexOf(Object.keys(state.diplomacy.factions).find((k) => state.diplomacy.factions[k] === f) ?? '') % FACTION_COLOURS.length] ?? NONE;
    },
    legend: ({ state }, text) => {
      const order = Object.keys(state.diplomacy.factions).sort();
      return [
        ...order.map((k, i) => ({ colour: FACTION_COLOURS[i % FACTION_COLOURS.length]!, label: state.diplomacy.factions[k]!.name })),
        { colour: NONE, label: text('mode.noFaction') },
      ];
    },
  },
  intel: {
    colour: (id, ctx) => {
      const owner = ctx.state.states[id]?.owner ?? '';
      if (owner === ctx.player) return OWN;
      return step(Math.max(1, ctx.intelOn(owner)?.levels.army ?? 0), 100);
    },
    legend: (_c, text) => [
      { colour: OWN, label: text('mode.yours') },
      ...ramp([text('mode.intelNone'), text('mode.intel', { n: '1-30' }), text('mode.intel', { n: '30-70' }), text('mode.intel', { n: '70-100' })]).slice(1),
    ],
  },
  weather: {
    colour: (id, { state, land }) => {
      const sky = skyOf(state, land, id);
      return sky === 'snow' ? SKY.snow : sky === 'mud' ? SKY.mud : SKY.clear;
    },
    legend: ({ land }, text) => {
      const effects = land?.terrainRules.weather?.effects;
      const why = (sky: 'mud' | 'snow') => (effects ? text(`mode.weatherWhy.${sky}`, { slower: effects[sky].movementCostMilli / 10, attack: `${effects[sky].attackMilli > 0 ? '+' : '−'}${Math.abs(effects[sky].attackMilli) / 10}` }) : text(`weather.${sky}`));
      return [{ colour: SKY.clear, label: text('weather.clear') }, { colour: SKY.mud, label: why('mud') }, { colour: SKY.snow, label: why('snow') }];
    },
  },
};

/** Weather colours: green for clear, brown for mud, near white for snow (apart in lightness as well as hue). */
const SKY: Record<'clear' | 'mud' | 'snow', Rgb> = { clear: [112, 150, 96], mud: [134, 92, 48], snow: [236, 242, 248] };

/** The weather over a state today: '' when the rules have no seasons. */
export function skyOf(state: GameState, land: LandData | undefined, stateId: string): 'clear' | 'mud' | 'snow' {
  const rules = land?.terrainRules.weather;
  const index = land?.stateIndex[stateId];
  if (!rules || !land || index === undefined) return 'clear';
  return weatherAt(rules, land.stateLat[index]!, dateFromHour(state.hour).month);
}

/** Every map mode, in the order of the buttons, with the key that picks it (Alt and the key). */
export const ALL_MODES: MapMode[] = ['political', 'diplomacy', 'factions', 'ideology', 'terrain', 'weather', 'supply', 'infrastructure', 'resources', 'industry', 'people', 'air', 'naval', 'occupation', 'intel', 'states', 'provinces'];

/** Green where the building can be queued (brighter with more room), red where it cannot, grey abroad. */
export function buildRoomColour(state: GameState, rules: EconomyRules, land: LandData, player: string, stateId: string, tool: BuildTool): Rgb {
  if (state.states[stateId]?.owner !== player) return NONE;
  if (!checkOrder(state, toolOrder(tool, player, stateId), rules, land).ok) return [150, 60, 50];
  const to = convertsTo(tool);
  const room = to ? Math.min(5, convertible(state, rules, stateId, to)) : rules.buildings[tool as Building].usesSlot ? Math.min(5, freeSlots(state, stateId)) : 3;
  return [110 - room * 14, 120 + room * 22, 70];
}
