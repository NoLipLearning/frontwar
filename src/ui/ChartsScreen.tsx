import { locale } from './lang/language';
import { useMemo, useState, type ReactNode } from 'react';
import { dateFromHour, estimate, hourFromDate, sortedIds, statSeries, STAT_KEYS, type Estimate, type GameState, type IntelField, type IntelReport, type IntelRules, type StatKey, type StatsHistory } from '../sim';
import { showEstimate } from './IntelPanel';
import { t } from './lang/en';
import { wt } from './lang/war.en';
import { countryName, byCountryName } from './names';

/** Series colours for the dark interface, in fixed order. A country keeps its colour while it stays picked. */
const SERIES = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'];
const MAX_SERIES = SERIES.length;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MAJORS = ['DEU', 'FRA', 'GBR', 'ITA', 'SUN', 'USA', 'JPN'];

/** Which intelligence field shows each figure of a foreign country (the Ledger's own, for those it has). */
const FIELDS: Record<StatKey, IntelField> = {
  workshops: 'industry', arsenals: 'industry', factories: 'industry', states: 'industry', provinces: 'industry',
  formations: 'army', armyStrength: 'army', warships: 'navy', aircraft: 'air', convoys: 'navy', convoysSunk: 'navy',
  equipment: 'industry', mandate: 'industry',
};

/**
 * One country's figure as the player may see it: their own in full, another's through their intelligence, as
 * in the Ledger. The key is the Ledger's, so both screens give the same range.
 */
export function seenFigure(rules: IntelRules, player: string, country: string, metric: StatKey, value: number, report: IntelReport | undefined, hour: number): Estimate {
  if (country === player || !report) return { kind: 'exact', value };
  return estimate(rules, value, report.levels[FIELDS[metric]], `${player}|${country}|ledger.${metric}`, hour);
}

/** Statistics shown with a decimal: army strength is stored in thousandths of a full formation. */
const SCALE: Partial<Record<StatKey, number>> = { armyStrength: 1000 };

interface Props {
  state: GameState;
  stats: StatsHistory;
  player: string;
  intel: IntelRules;
  intelOn: (country: string) => IntelReport | undefined;
  /** The screen's banner (ScreenHead). */
  head: ReactNode;
}

const W = 760;
const H = 300;
const PAD = { left: 52, right: 14, top: 12, bottom: 26 };

function niceMax(v: number): number {
  if (v <= 0) return 1;
  const mag = 10 ** Math.floor(Math.log10(v));
  for (const step of [1, 2, 2.5, 5, 10]) if (step * mag >= v) return step * mag;
  return 10 * mag;
}

const fmt = (v: number, scale = 1) =>
  scale === 1 ? Math.round(v).toLocaleString(locale()) : (v / scale).toLocaleString(locale(), { maximumFractionDigits: 1, minimumFractionDigits: 1 });

/** Every country over time: factories, land, armies, fleets, aircraft and more, one line per country. */
export function ChartsScreen({ state, stats, player, intel, intelOn, head }: Props) {
  const [metric, setMetric] = useState<StatKey>('factories');
  // Fixed slots: removing a country frees its colour without repainting the others.
  const [slots, setSlots] = useState<(string | null)[]>(() => {
    const first = [player, ...MAJORS.filter((id) => id !== player)].filter((id) => state.countries[id]).slice(0, 6);
    return [...first, ...new Array(MAX_SERIES - first.length).fill(null)];
  });
  const [hover, setHover] = useState<number | null>(null);

  const picked = slots.map((id, slot) => (id ? { id, slot } : null)).filter((x): x is { id: string; slot: number } => x !== null);
  const scale = SCALE[metric] ?? 1;
  const n = stats.hours.length;
  const history = useMemo(
    () => picked.map((p) => ({ ...p, values: statSeries(stats, p.id, metric) })),
    // The history object is changed in place as the game runs, so the sample count is part of the key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [stats, n, metric, slots],
  );
  // What the lines show: a foreign figure known only roughly is drawn at the middle of its range and named as
  // a range; an unknown one is not drawn at all.
  const series = history.map((s) => {
    const report = intelOn(s.id);
    const seen = s.values.map((v) => (v === null ? null : seenFigure(intel, player, s.id, metric, v, report, state.hour)));
    return {
      ...s,
      seen,
      values: seen.map((e) => (e === null || e.kind === 'unknown' ? null : e.kind === 'exact' ? e.value : Math.round((e.low + e.high) / 2))),
    };
  });
  const unknown = series.filter((s) => s.seen.some((e) => e?.kind === 'unknown'));
  const rough = series.some((s) => s.seen.some((e) => e?.kind === 'range'));
  const text = (e: Estimate | null | undefined): string =>
    !e ? '–' : e.kind === 'range' && scale !== 1 ? t('intel.range', { low: fmt(e.low, scale), high: fmt(e.high, scale) }) : e.kind === 'exact' ? fmt(e.value, scale) : showEstimate(e);
  const top = niceMax(Math.max(0, ...series.flatMap((s) => s.values.filter((v): v is number => v !== null))));
  const h0 = stats.hours[0] ?? 0;
  const h1 = Math.max(stats.hours[n - 1] ?? 1, h0 + 1);
  const x = (hour: number) => PAD.left + ((hour - h0) / (h1 - h0)) * (W - PAD.left - PAD.right);
  const y = (v: number) => H - PAD.bottom - (v / top) * (H - PAD.top - PAD.bottom);

  const years: number[] = [];
  const y0 = dateFromHour(h0).year;
  const y1 = dateFromHour(h1).year;
  const yearStep = Math.max(1, Math.ceil((y1 - y0 + 1) / 8));
  for (let yr = y0; yr <= y1; yr += yearStep) years.push(yr);
  const hourOfYear = (yr: number) => hourFromDate(yr, 1, 1);

  const path = (values: (number | null)[]) => {
    let d = '';
    let pen = false;
    values.forEach((v, i) => {
      if (v === null) {
        pen = false;
        return;
      }
      d += `${pen ? 'L' : 'M'}${x(stats.hours[i]!).toFixed(1)},${y(v).toFixed(1)}`;
      pen = true;
    });
    return d;
  };

  const onMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * W;
    let best = 0;
    for (let i = 1; i < n; i++) if (Math.abs(x(stats.hours[i]!) - px) < Math.abs(x(stats.hours[best]!) - px)) best = i;
    setHover(n > 0 ? best : null);
  };

  const available = byCountryName(state, sortedIds(state.countries).filter((id) => !slots.includes(id) && stats.rows[id]));
  const hoverAt = hover !== null && hover < n ? hover : null;
  const hoverRows = hoverAt === null ? [] : series.map((s) => ({ ...s, v: s.values[hoverAt] ?? null, e: s.seen[hoverAt] ?? null })).sort((a, b) => (b.v ?? -1) - (a.v ?? -1) || a.id.localeCompare(b.id));
  const dateText = (hour: number) => {
    const d = dateFromHour(hour);
    return `${d.day} ${MONTHS[d.month - 1]} ${d.year}`;
  };

  return (
      <section className="panel charts" aria-label={t('charts.title')} data-testid="charts">
        {head}
        <header className="charts-head">
          <span className="muted">{t('charts.every', { days: stats.gapDays })}</span>
        </header>
        <div className="chart-metrics" role="group" aria-label={t('charts.metric')}>
          {STAT_KEYS.map((k) => (
            <button key={k} className={metric === k ? 'active' : ''} onClick={() => setMetric(k)} title={t(`stat.${k}.hint`)}>
              {t(`stat.${k}`)}
            </button>
          ))}
        </div>
        <p className="hint">{t(`stat.${metric}.hint`)}</p>
        {n < 2 && <p className="hint" data-testid="charts-early">{t('charts.early', { days: stats.gapDays })}</p>}
        {unknown.length > 0 && <p className="hint" data-testid="charts-unknown">{t('charts.unknown', { names: unknown.map((s) => countryName(state, s.id)).join(', ') })}</p>}
        {rough && <p className="hint">{t('charts.rough')}</p>}
        <div className="chart-wrap">
          <svg viewBox={`0 0 ${W} ${H}`} className="chart" onMouseMove={onMove} onMouseLeave={() => setHover(null)} data-testid="chart">
            {[0, 0.25, 0.5, 0.75, 1].map((f) => (
              <g key={f}>
                <line x1={PAD.left} x2={W - PAD.right} y1={y(top * f)} y2={y(top * f)} className={f === 0 ? 'axis' : 'grid'} />
                <text x={PAD.left - 6} y={y(top * f) + 4} textAnchor="end" className="tick">{fmt(top * f, scale)}</text>
              </g>
            ))}
            {years.map((yr) => {
              const hx = hourOfYear(yr);
              if (hx < h0 || hx > h1) return null;
              return (
                <text key={yr} x={x(hx)} y={H - 8} textAnchor="middle" className="tick">{yr}</text>
              );
            })}
            {series.map((s) => (
              <path key={s.id} d={path(s.values)} fill="none" stroke={SERIES[s.slot]} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            ))}
            {n === 1 && series.map((s) => s.values[0] !== null && <circle key={s.id} cx={x(stats.hours[0]!)} cy={y(s.values[0]!)} r={4} fill={SERIES[s.slot]} />)}
            {hoverAt !== null && (
              <g>
                <line x1={x(stats.hours[hoverAt]!)} x2={x(stats.hours[hoverAt]!)} y1={PAD.top} y2={H - PAD.bottom} className="crosshair" />
                {series.map((s) => s.values[hoverAt] != null && (
                  <circle key={s.id} cx={x(stats.hours[hoverAt]!)} cy={y(s.values[hoverAt]!)} r={4} fill={SERIES[s.slot]} stroke="#1d232b" strokeWidth={2} />
                ))}
              </g>
            )}
          </svg>
          {hoverAt !== null && (
            <div className="chart-tip" style={{ left: `${(x(stats.hours[hoverAt]!) / W) * 100}%` }}>
              <strong>{dateText(stats.hours[hoverAt]!)}</strong>
              {hoverRows.map((r) => (
                <div key={r.id} className="tip-row">
                  <span className="key" style={{ background: SERIES[r.slot] }} />
                  <span>{countryName(state, r.id)}</span>
                  <span className="num">{text(r.e)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
        <table className="chart-table">
          <thead>
            <tr>
              <th>{t('charts.country')}</th>
              <th className="num">{t('charts.start')}</th>
              <th className="num">{t('charts.now')}</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {series.map((s) => {
              const a = s.seen.find((e) => e !== null);
              const b = s.seen[s.seen.length - 1];
              return (
                <tr key={s.id}>
                  <td><span className="key" style={{ background: SERIES[s.slot] }} /> {countryName(state, s.id)}</td>
                  <td className="num">{text(a)}</td>
                  <td className="num">{b ? text(b) : t('charts.gone')}</td>
                  <td>
                    <button className="small" aria-label={t('charts.remove')} title={t('charts.remove')} onClick={() => setSlots((sl) => sl.map((id) => (id === s.id ? null : id)))}>×</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <div className="chart-add">
          <select
            value=""
            disabled={!slots.includes(null)}
            title={slots.includes(null) ? '' : wt('why.chartFull')}
            onChange={(e) => {
              const id = e.target.value;
              if (!id) return;
              setSlots((sl) => {
                const free = sl.indexOf(null);
                return free < 0 ? sl : sl.map((v, i) => (i === free ? id : v));
              });
            }}
          >
            <option value="">{slots.includes(null) ? t('charts.add') : t('charts.full', { n: MAX_SERIES })}</option>
            {available.map((id) => (
              <option key={id} value={id}>{countryName(state, id)}</option>
            ))}
          </select>
        </div>
      </section>
  );
}
