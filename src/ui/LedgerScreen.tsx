import { locale } from './lang/language';
import { useState, type ReactNode } from 'react';
import { STAT_KEYS, estimate, isAlive, measureCountries, sortedIds, type GameState, type IntelField, type IntelReport, type IntelRules, type LandData, type StatKey } from '../sim';
import { t, type TextKey } from './lang/en';
import { showEstimate } from './IntelPanel';
import { countryName } from './names';

/** The ledger's columns: what each counts, and which intelligence field shows it for a foreign country. */
export const LEDGER_COLUMNS: { key: StatKey | 'manpower'; field: IntelField }[] = [
  { key: 'workshops', field: 'industry' },
  { key: 'arsenals', field: 'industry' },
  { key: 'states', field: 'industry' },
  { key: 'formations', field: 'army' },
  { key: 'manpower', field: 'army' },
  { key: 'warships', field: 'navy' },
  { key: 'aircraft', field: 'air' },
  { key: 'equipment', field: 'industry' },
  { key: 'convoysSunk', field: 'navy' },
];

interface Props {
  state: GameState;
  land?: LandData;
  player: string;
  intel: IntelRules;
  intelOn: (country: string) => IntelReport | undefined;
  onPick: (country: string) => void;
  /** The screen's banner (ScreenHead). */
  head: ReactNode;
}

/**
 * The ledger: every country side by side in one sortable table. Foreign figures go through the
 * player's intelligence like everywhere else, so a country little is known about shows ranges or
 * question marks, and the tooltip says how well it is known.
 */
export function LedgerScreen({ state, land, player, intel, intelOn, onPick, head }: Props) {
  const [sortBy, setSortBy] = useState<string>('workshops');
  /** A second press on the sorted column turns the order round. */
  const [flip, setFlip] = useState(false);
  const sortOn = (key: string) => { setFlip(key === sortBy ? !flip : false); setSortBy(key); };
  const [filter, setFilter] = useState('');
  const measured = measureCountries(state, land);
  const value = (id: string, key: StatKey | 'manpower') => (key === 'manpower' ? state.countries[id]?.manpower ?? 0 : measured[id]?.[STAT_KEYS.indexOf(key)] ?? 0);
  const ids = sortedIds(state.countries)
    .filter((id) => isAlive(state, id))
    .filter((id) => filter === '' || countryName(state, id).toLowerCase().includes(filter.toLowerCase()));
  // Sorting uses what the player sees: the middle of a range, nothing for an unknown.
  const seen = (id: string, col: (typeof LEDGER_COLUMNS)[number]): { text: string; sortValue: number; why: string } => {
    const n = value(id, col.key);
    const hint = t(`ledger.hint.${col.key}` as TextKey);
    if (id === player) return { text: n.toLocaleString(locale()), sortValue: n, why: hint };
    const level = intelOn(id)?.levels[col.field] ?? 100;
    const e = estimate(intel, n, level, `${player}|${id}|ledger.${col.key}`, state.hour);
    const sortValue = e.kind === 'exact' ? e.value : e.kind === 'range' ? (e.low + e.high) / 2 : -1;
    return { text: showEstimate(e), sortValue, why: `${hint}\n${t('ledger.known', { field: t(`intel.field.${col.field}` as TextKey), level })}` };
  };
  const col = LEDGER_COLUMNS.find((c) => c.key === sortBy);
  const rows = ids
    .map((id) => ({ id, cells: LEDGER_COLUMNS.map((c) => seen(id, c)) }))
    .sort((a, b) => {
      if (!col) return a.id < b.id ? -1 : 1;
      const i = LEDGER_COLUMNS.indexOf(col);
      return (flip ? -1 : 1) * (b.cells[i]!.sortValue - a.cells[i]!.sortValue) || (a.id < b.id ? -1 : 1);
    });
  return (
      <section className="panel ledger-screen" aria-label={t('ledger.title')} data-testid="ledger">
        {head}
        <p className="hint">{t('ledger.why')}</p>
        <input value={filter} placeholder={t('ledger.filter')} aria-label={t('ledger.filter')} onChange={(e) => setFilter(e.target.value)} />
        <div className="scroll">
          <table className="ledger plain" data-testid="ledger-table">
            <thead>
              <tr>
                <th><button className="link" onClick={() => sortOn('name')}>{t('ledger.country')}</button></th>
                {LEDGER_COLUMNS.map((c) => (
                  <th key={c.key} className="num" aria-sort={sortBy === c.key ? (flip ? 'ascending' : 'descending') : 'none'}>
                    <button className={`link${sortBy === c.key ? ' active' : ''}`} title={t(`ledger.hint.${c.key}` as TextKey)} onClick={() => sortOn(c.key)}>{t(`ledger.col.${c.key}` as TextKey)}</button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className={r.id === player ? 'mine' : ''}>
                  <td><button className="link" onClick={() => onPick(r.id)}>{countryName(state, r.id)}</button></td>
                  {r.cells.map((c, i) => <td key={LEDGER_COLUMNS[i]!.key} className="num" title={c.why}>{c.text}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
  );
}
