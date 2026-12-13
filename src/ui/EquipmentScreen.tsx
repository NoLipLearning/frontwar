import { MILLI, equipmentLedger, type GameState, type LandData } from '../sim';
import { EquipmentPicture } from './Art';
import { historyDays, stockChange, stockHistory } from './equipmentHistory';
import { en as EN_KEYS, t, type TextKey } from './lang/en';
import { locale } from './lang/language';
import { wt } from './lang/war.en';
import { RULES } from './useGame';

const W = 70, H = 18;

/** A small line of how the store has moved, with the latest value marked. Needs two samples. */
function Sparkline({ values, label }: { values: number[]; label: string }) {
  if (values.length < 2) return <span className="muted">—</span>;
  const lo = Math.min(...values), hi = Math.max(...values), span = Math.max(1, hi - lo);
  const points = values.map((v, i) => `${((i * W) / (values.length - 1)).toFixed(1)},${(H - 2 - ((v - lo) * (H - 4)) / span).toFixed(1)}`);
  const last = points[points.length - 1]!.split(',');
  return (
    <svg className="sparkline" width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
      <polyline points={points.join(' ')} fill="none" stroke="currentColor" strokeWidth="1.3" />
      <circle cx={last[0]} cy={last[1]} r="2" fill="currentColor" />
    </svg>
  );
}

const signedNumber = (n: number) => (n > 0 ? '+' : '') + n.toLocaleString(locale(), { maximumFractionDigits: 1 });

/** Every kind of equipment: in store, what the forces need, made a day, how the store moved, and its history. */
export function EquipmentScreen({ state, land, player }: { state: GameState; land: LandData | undefined; player: string }) {
  const name = (id: string) => (`equipment.${id}` in EN_KEYS ? t(`equipment.${id}` as TextKey) : id);
  const days = historyDays(player);
  return (
    <>
      <table className="resources" data-testid="equipment">
        <thead>
          <tr>
            <th>{t('equipment.kind')}</th>
            <th className="num">{t('equipment.stock')}</th>
            <th className="num" title={wt('stock.needWhy')}>{wt('stock.need')}</th>
            <th className="num">{t('equipment.made')}</th>
            <th className="num" title={wt('stock.changeWhy')}>{wt('stock.change')}</th>
            <th title={wt('stock.graphWhy', { n: days })}>{wt('stock.graph')}</th>
          </tr>
        </thead>
        <tbody>
          {equipmentLedger(state, RULES, land, player).map((e) => {
            const week = stockChange(player, e.equipment, 7);
            const history = stockHistory(player, e.equipment);
            const made = e.madeDailyMilli / MILLI;
            return (
              <tr key={e.equipment} data-testid={`equipment-${e.equipment}`} title={t('equipment.why', { arsenals: e.arsenals, shortfall: e.shortfall.toLocaleString(locale()) })}>
                <td><EquipmentPicture id={e.equipment} small />{name(e.equipment)}</td>
                <td className="num">{e.stock.toLocaleString(locale())}</td>
                <td className={`num ${e.shortfall > 0 ? 'bad' : e.missing > 0 ? '' : 'good'}`} title={wt('stock.needLine', { inUse: e.inUse.toLocaleString(locale()), missing: e.missing.toLocaleString(locale()), stock: e.stock.toLocaleString(locale()), shortfall: e.shortfall.toLocaleString(locale()) })}>{e.missing.toLocaleString(locale())}</td>
                <td className="num" title={wt('stock.madeLine', { arsenals: e.arsenals, made: made.toFixed(2) })}>{made.toFixed(2)}</td>
                <td className={`num ${week === undefined || week === 0 ? 'muted' : week > 0 ? 'good' : 'bad'}`} title={wt('stock.changeLine', { made: made.toFixed(2), n: Math.min(7, Math.max(0, history.length - 1)) })}>
                  {week === undefined ? '—' : signedNumber(Math.round((week * 10) / Math.max(1, Math.min(7, history.length - 1))) / 10)}
                </td>
                <td><Sparkline values={history} label={wt('stock.graphLabel', { name: name(e.equipment) })} /></td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="hint">{t('equipment.note')}</p>
      <p className="hint">{wt('stock.note')}</p>
    </>
  );
}
