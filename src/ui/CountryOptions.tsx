import type { GameState } from '../sim';
import { countryName, pickGroups } from './names';
import { st } from './lang/setup.en';

/** The options of a "which country" list: only countries worth playing, under headings, by name. */
export function CountryOptions({ state, agendaTrees, also }: { state: GameState; agendaTrees: Record<string, string>; /** A country to list whatever its size: the one being played. */ also?: string }) {
  const groups = pickGroups(state, agendaTrees);
  const listed = groups.some((g) => g.ids.includes(also ?? ''));
  return (
    <>
      {also && !listed && state.countries[also] && <option value={also}>{countryName(state, also)}</option>}
      {groups.map(({ group, ids }) => (
        <optgroup key={group} label={st(`country.group.${group}`)}>
          {ids.map((id) => <option key={id} value={id}>{countryName(state, id)}</option>)}
        </optgroup>
      ))}
    </>
  );
}
