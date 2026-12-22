import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { newGameState, type Scenario } from '../src/game/setup';
import { fingerprint, hourFromDate, loadGame, type GameState, type WorldMap } from '../src/sim';
import { COUNTRY_NAMES, STATE_NAMES, countryName, livingCountries, mapNames, nameWorld, pickGroups, playableCountries } from '../src/ui/names';
import { findCountry } from '../src/ui/console';

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const world = read('public/map/world.json') as WorldMap;
const trees = (read('data/agendas/index.json') as { countries: Record<string, string> }).countries;
const start1936 = () => newGameState(read('public/scenario/1936.json') as Scenario);
const start1939 = () => loadGame((read('public/scenario/1939.json') as { save: string }).save);

/** Names no atlas of 1936 to 1939 prints. */
const COUNTRY_ANACHRONISMS = ['ESB', 'KAB', 'Siachen Glacier', 'Israel', 'South Sudan', 'Bangladesh', 'Pakistan', 'Dem. Rep. Korea', 'Republic of Korea', 'Lao PDR', 'Myanmar', 'Sri Lanka', 'Indonesia', 'Malaysia', 'Vietnam', 'Taiwan', 'Brunei Darussalam',
  "Côte d'Ivoire", 'Kingdom of eSwatini', 'Ghana', 'Benin', 'Burkina Faso', 'Mali', 'Tanzania', 'Zambia', 'Zimbabwe', 'Malawi', 'Botswana', 'Lesotho', 'Namibia', 'Rwanda', 'Burundi', 'Djibouti', 'Somalia', 'Central African Republic', 'Guinea-Bissau', 'Equatorial Guinea', 'Western Sahara',
  'Democratic Republic of the Congo', 'Republic of the Congo', 'Republic of Cabo Verde', 'United Arab Emirates', 'Jordan', 'Belize', 'Guyana', 'Suriname', 'Vanuatu', 'Kiribati', 'Papua New Guinea', 'Timor-Leste', 'Federated States of Micronesia', 'Falkland Islands / Malvinas'];
const STATE_ANACHRONISMS = /Kalimantan|Pradesh|Pakhtunkhwa|Westphalia-|North Rhine|Nunavut|Republic|Krai\b|Autonomous|West Bank|Northern Cyprus|KwaZulu|Limpopo|Tocantins|Prefecture|Voivodeship|Community Development|National Park|French Guiana|Volgograd|Donetsk|Luhansk|Kyiv|Almaty/;

describe('names of the time', () => {
  for (const [year, make] of [[1936, start1936], [1939, start1939]] as const) {
    it(`shows no modern country name at the ${year} start`, () => {
      const state = make();
      const shown = Object.keys(state.countries).map((id) => countryName(state, id));
      expect(shown.filter((n) => COUNTRY_ANACHRONISMS.includes(n))).toEqual([]);
      expect(shown.filter((n) => /^[A-Z]{3}$/.test(n))).toEqual([]);
      expect(new Set(shown).size).toBe(shown.length);
    });

    it(`offers only countries that own land in ${year}, by name`, () => {
      const state = make();
      const alive = livingCountries(state);
      const ids = playableCountries(state);
      expect(ids.filter((id) => !alive.has(id))).toEqual([]);
      const names = ids.map((id) => countryName(state, id));
      expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, 'en')));
      for (const id of ['DEU', 'GBR', 'FRA', 'SUN', 'USA', 'ITA', 'JPN', 'POL', 'CAN', 'IND', 'THA', 'XMC']) expect(ids, id).toContain(id);
      for (const id of ['KAB', 'ESB', 'KAS', 'IMN', 'ISR', 'SDS', 'BGD', 'PRK', 'LAO', 'CIV', 'SWZ', 'HKG']) expect(ids, id).not.toContain(id);
      const groups = pickGroups(state, trees);
      expect(groups.flatMap((g) => g.ids).sort()).toEqual([...ids].sort());
      expect(groups[0]!.group).toBe('own');
      expect(groups[0]!.ids).toContain('POL');
    });
  }

  it('leaves out Austria and Ethiopia once they are gone', () => {
    const state = start1939();
    for (const id of ['AUT', 'ETH', 'CSK', 'ALB']) expect(playableCountries(state), id).not.toContain(id);
    expect(mapNames(state).AUT).toBeUndefined();
  });

  it('follows the calendar, freedom and the player', () => {
    const state = start1936();
    expect(countryName(state, 'THA')).toBe('Siam');
    expect(countryName(state, 'IRL')).toBe('Irish Free State');
    expect(countryName(start1939(), 'THA')).toBe('Thailand');
    state.hour = hourFromDate(1939, 6, 23);
    expect(countryName(state, 'THA')).toBe('Siam');
    state.hour += 24;
    expect(countryName(state, 'THA')).toBe('Thailand');
    expect(countryName(state, 'IDN')).toBe('Dutch East Indies');
    state.countries.IDN!.overlord = '';
    expect(countryName(state, 'IDN')).toBe('Indonesia');
    state.countries.THA!.name = 'Ayutthaya';
    expect(countryName(state, 'THA')).toBe('Ayutthaya');
    state.countries.IRN_R = { ...state.countries.IRN!, id: 'IRN_R', name: 'Communist Iran' };
    state.countries.LKA_R = { ...state.countries.LKA!, id: 'LKA_R', name: 'Communist Sri Lanka' };
    expect(countryName(state, 'IRN_R')).toBe('Communist Iran');
    expect(countryName(state, 'LKA_R')).toBe('Communist Ceylon');
  });

  it('never changes the game, and the console knows both names', () => {
    const state: GameState = start1936();
    const before = fingerprint(state);
    mapNames(state);
    playableCountries(state);
    expect(fingerprint(state)).toBe(before);
    expect(findCountry(state, 'siam')).toBe('THA');
    expect(findCountry(state, 'thailand')).toBe('THA');
  });

  it('fits the map data: every entry replaces a name that is there, and every state reads as in the 1930s', () => {
    const stock = Object.fromEntries(world.countries.map((c) => [c.id, c.name]));
    const scenario = read('public/scenario/1936.json') as Scenario;
    for (const [id, entry] of Object.entries(COUNTRY_NAMES)) {
      expect(entry.stock, id).toBe(stock[id]);
      expect(entry.stock, id).toBe(scenario.countries.find((c) => c.id === id)?.name);
    }
    const ids = new Set(world.states.map((s) => s.id));
    expect(Object.keys(STATE_NAMES).filter((id) => !ids.has(id))).toEqual([]);
    const named = nameWorld(structuredClone(world));
    expect(named.states.filter((s) => STATE_ANACHRONISMS.test(s.name)).map((s) => `${s.id} ${s.name}`)).toEqual([]);
    expect(named.countries.filter((c) => COUNTRY_ANACHRONISMS.includes(c.name))).toEqual([]);
    expect(named.states.map((s) => s.id)).toEqual(world.states.map((s) => s.id));
  });
});
