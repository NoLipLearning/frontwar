import { useState } from 'react';
import { sortedIds, type ArmyState, type GameState } from '../sim';
import { t } from './lang/en';
import { unitName } from './ArmyPanel';
import { designName } from './FormationsPanel';

type SortKey = 'name' | 'strength' | 'organisation';

/**
 * Every formation of the player in one table: its design, army, place, strength and organisation as
 * bars, and what it is doing. Filter by army, sort by any column, click a row to find it on the map.
 */
export function FormationOverview({ state, player, armies, placeName, onPick, armyName }: {
  state: GameState;
  player: string;
  armies: ArmyState[];
  placeName: (province: number) => string;
  onPick?: (unit: string) => void;
  armyName: (army: ArmyState) => string;
}) {
  const [filter, setFilter] = useState('all');
  const [sort, setSort] = useState<SortKey>('organisation');
  const armyOf = new Map<string, ArmyState>();
  for (const a of armies) for (const u of a.units) armyOf.set(u, a);
  const mine = sortedIds(state.units).map((id) => state.units[id]!).filter((u) => u.owner === player);
  const fortunes = state.fortunes ?? {};
  const fighting = (u: (typeof mine)[number]) => fortunes[u.province] !== undefined || (u.path[0] !== undefined && fortunes[u.path[0]] !== undefined);
  const shown = mine
    .filter((u) => filter === 'all' || (filter === 'loose' ? !armyOf.has(u.id) : armyOf.get(u.id)?.id === filter))
    .sort((a, b) => {
      const d = sort === 'strength' ? a.strengthMilli - b.strengthMilli : sort === 'organisation' ? a.organisationMilli - b.organisationMilli : 0;
      return d || (sort === 'name' ? designName(state, a.formation).localeCompare(designName(state, b.formation), 'en') : 0) || (a.id < b.id ? -1 : 1);
    });
  const battles = mine.filter(fighting).length;
  const worn = mine.filter((u) => u.organisationMilli < 300).length;
  const head = (key: SortKey, label: string) => (
    <th className={`sortable${sort === key ? ' sorted' : ''}`} onClick={() => setSort(key)} title={t('overview.sortWhy')}>{label}</th>
  );
  return (
    <div className="overview" data-testid="formation-overview">
      <div className="overview-head">
        <span title={t('overview.countWhy')}><b>{mine.length}</b> {t('overview.formations')}</span>
        <span className={battles ? 'bad' : 'muted'} title={t('overview.fightingWhy')}>⚔ {battles}</span>
        <span className={worn ? 'bad' : 'muted'} title={t('overview.wornWhy')}>▼ {worn}</span>
        <select value={filter} onChange={(e) => setFilter(e.target.value)} aria-label={t('overview.filter')} data-testid="overview-filter">
          <option value="all">{t('overview.all')}</option>
          <option value="loose">{t('overview.loose')}</option>
          {armies.map((a) => <option key={a.id} value={a.id}>{armyName(a)}</option>)}
        </select>
      </div>
      <div className="overview-scroll">
        <table className="overview-table">
          <thead>
            <tr>
              {head('name', t('overview.name'))}
              <th>{t('overview.where')}</th>
              {head('strength', t('overview.strength'))}
              {head('organisation', t('overview.organisation'))}
              <th />
            </tr>
          </thead>
          <tbody>
            {shown.map((u) => {
              const str = Math.round(u.strengthMilli / 10);
              const org = Math.round(u.organisationMilli / 10);
              const status = fighting(u) ? '⚔' : u.path.length > 0 ? '→' : (u.dugInMilli ?? 0) > 0 ? '▣' : '';
              const statusWhy = fighting(u) ? t('overview.status.fighting') : u.path.length > 0 ? t('overview.status.marching', { to: placeName(u.path[u.path.length - 1]!) }) : (u.dugInMilli ?? 0) > 0 ? t('overview.status.dug') : t('overview.status.idle');
              return (
                <tr key={u.id} onClick={() => onPick?.(u.id)} className={onPick ? 'clickable' : ''} data-testid={`overview-${u.id}`}>
                  <td>
                    <span className="ov-name">{unitName(state, u)}</span>
                    <small className="muted">{armyOf.get(u.id) ? armyName(armyOf.get(u.id)!) : t('overview.noArmy')}</small>
                  </td>
                  <td className="muted">{placeName(u.province)}</td>
                  <td title={t('overview.strengthWhy', { n: str })}><span className="ov-bar str"><span style={{ width: `${str}%` }} /></span></td>
                  <td title={t('overview.organisationWhy', { n: org })}><span className={`ov-bar org${org < 30 ? ' low' : ''}`}><span style={{ width: `${org}%` }} /></span></td>
                  <td className="ov-status" title={statusWhy}>{status}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
