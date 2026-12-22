import { useState } from 'react';
import { sortedIds, type GameState, type LandData, type ResearchRules } from '../sim';
import { t } from './lang/en';
import { rt } from './lang/research.en';
import { armyName, generalName } from './ArmiesPanel';
import { ENTRIES, entryTitle } from './Encyclopaedia';
import { countryName, livingCountries } from './names';
import capitalsCsv from '../../data/history/capitals_1936.csv?raw';

/** Capital cities of 1936 ("Warsaw", "Paris") by country, from the history data. */
const CAPITAL_CITIES: { country: string; city: string }[] = capitalsCsv.split(/\r?\n/).slice(1).map((line) => line.split(',')).filter((c) => c[0] && c[1]).map((c) => ({ country: c[0]!, city: c[1]! }));

export interface SearchHit {
  kind: 'country' | 'city' | 'state' | 'army' | 'tech' | 'topic';
  id: string;
  label: string;
  /** A province to show, when the hit is a place. */
  province?: number;
}

interface Props {
  state: GameState;
  land?: LandData;
  player: string;
  research?: ResearchRules;
  states: { id: string; name: string }[];
  onHit: (hit: SearchHit) => void;
}

const MAX_HITS = 12;

/** Everything findable by name: countries, states, the player's armies and generals, technologies and encyclopaedia pages. */
export function searchAll(query: string, { state, land, player, research, states }: Omit<Props, 'onHit'>): SearchHit[] {
  const q = query.trim().toLowerCase();
  if (q.length < 2) return [];
  const hits: SearchHit[] = [];
  const has = (text: string) => text.toLowerCase().includes(q);
  const alive = livingCountries(state);
  for (const id of sortedIds(state.countries)) {
    const c = state.countries[id]!;
    if (!alive.has(id)) continue;
    const label = countryName(state, id);
    // The modern name finds the country too ("Thailand" for Siam).
    if (has(label) || has(c.name)) hits.push({ kind: 'country', id, label, province: c.capital || land?.provincesOfState[sortedIds(state.states).find((x) => state.states[x]!.owner === id) ?? '']?.[0] });
  }
  for (const c of CAPITAL_CITIES) {
    const country = state.countries[c.country];
    if (country?.capital && has(c.city)) hits.push({ kind: 'city', id: c.country, label: c.city, province: country.capital });
  }
  for (const s of states) if (has(s.name)) hits.push({ kind: 'state', id: s.id, label: s.name, province: land?.provincesOfState[s.id]?.[0] });
  for (const id of sortedIds(state.armies)) {
    const a = state.armies[id]!;
    if (a.owner !== player) continue;
    const label = `${armyName(a)} (${generalName(a)})`;
    if (has(label)) hits.push({ kind: 'army', id, label, province: state.units[a.units[0] ?? '']?.province });
  }
  for (const tech of research?.techs ?? []) {
    const label = rt(`tech.${tech.id}`);
    if (has(label)) hits.push({ kind: 'tech', id: tech.id, label });
  }
  for (const id of ENTRIES) if (has(entryTitle(id))) hits.push({ kind: 'topic', id, label: entryTitle(id) });
  // Names that start with the words typed come first.
  return hits.sort((a, b) => Number(!a.label.toLowerCase().startsWith(q)) - Number(!b.label.toLowerCase().startsWith(q)) || a.label.localeCompare(b.label, 'en')).slice(0, MAX_HITS);
}

/** A box in the top bar that finds a country, state, army, general, technology or encyclopaedia page by name and goes to it. */
export function SearchBox(props: Props) {
  const [query, setQuery] = useState('');
  const [at, setAt] = useState(0);
  const hits = searchAll(query, props);
  const go = (hit: SearchHit | undefined) => {
    if (!hit) return;
    props.onHit(hit);
    setQuery('');
  };
  return (
    <div className="search" role="search">
      <input
        value={query}
        placeholder={t('search.placeholder')}
        aria-label={t('search.label')}
        title={t('search.why')}
        data-testid="search"
        onChange={(e) => { setQuery(e.target.value); setAt(0); }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setAt(Math.min(hits.length - 1, at + 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setAt(Math.max(0, at - 1)); }
          else if (e.key === 'Enter') go(hits[at]);
          else if (e.key === 'Escape') setQuery('');
        }}
      />
      {hits.length > 0 && (
        <ul className="search-hits panel" role="listbox">
          {hits.map((h, i) => (
            <li key={`${h.kind}-${h.id}`} role="option" aria-selected={i === at}>
              <button className={i === at ? 'active' : ''} onMouseDown={(e) => { e.preventDefault(); go(h); }}>
                {h.label} <small>{t(`search.kind.${h.kind}`)}</small>
              </button>
            </li>
          ))}
        </ul>
      )}
      {query.trim().length >= 2 && hits.length === 0 && <div className="search-hits panel muted">{t('search.none')}</div>}
    </div>
  );
}
