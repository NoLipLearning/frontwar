import { useMemo } from 'react';
import { alarmChanges, dateFromHour, type AlarmLog, type GameState } from '../sim';
import { newsLine } from './DiplomacyPanel';
import { CloseButton } from './Hud';
import { wt } from './lang/war.en';

const W = 460;
const H = 150;
const PAD = { left: 34, right: 10, top: 8, bottom: 18 };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const points = (n: number) => (n / 10).toFixed(1);

/** "5 Sep 1939" for a game day. */
const dayText = (day: number) => {
  const d = dateFromHour(day * 24);
  return `${d.day} ${MONTHS[d.month - 1]} ${d.year}`;
};

/** A small window: Alarm over the whole game, and the days it moved with the news of each. */
export function AlarmHistory({ state, log, onClose }: { state: GameState; log: AlarmLog; onClose: () => void }) {
  const now = state.diplomacy.alarmMilli;
  const today = Math.floor(state.hour / 24);
  const lastRecent = log.recent[log.recent.length - 1]?.day ?? 0;
  const changes = useMemo(() => alarmChanges(log), [log, lastRecent, log.recent.length]);
  // The long series, then today's value as the final point.
  // (A day already in the series is replaced by the live value; a lone point is stretched to a flat line.)
  const keep = log.days.filter((d) => d < today);
  const xs = [...keep, today];
  const ys = [...log.milli.slice(0, keep.length), now];
  const x0 = xs[0] ?? 0;
  const x1 = Math.max(xs[xs.length - 1] ?? 1, x0 + 1);
  const x = (day: number) => PAD.left + ((day - x0) / (x1 - x0)) * (W - PAD.left - PAD.right);
  const y = (milli: number) => H - PAD.bottom - (milli / 1000) * (H - PAD.top - PAD.bottom);
  if (xs.length === 1) { xs.push(x1); ys.push(now); }
  const line = xs.map((d, i) => `${x(d).toFixed(1)},${y(ys[i]!).toFixed(1)}`).join(' ');
  const area = `${x(x0).toFixed(1)},${y(0)} ${line} ${x(x1).toFixed(1)},${y(0)}`;

  return (
    <div className="confirm-back" role="presentation" onClick={onClose}>
      <section className="panel alarm-history" role="dialog" aria-label={wt('alarmLog.title')} data-testid="alarm-history" onClick={(e) => e.stopPropagation()}>
        <div className="alarm-history-head">
          <h2>{wt('alarmLog.title')}</h2>
          <span className="alarm-now" title={wt('alarmLog.nowWhy')} data-testid="alarm-history-now">{wt('alarmLog.now', { n: points(now) })}</span>
          <CloseButton onClose={onClose} testid="alarm-history-close" />
        </div>
        <svg className="alarm-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={wt('alarmLog.chart')}>
          <title>{wt('alarmLog.chartWhy')}</title>
          {[0, 250, 500, 750, 1000].map((m) => (
            <g key={m}>
              <line x1={PAD.left} x2={W - PAD.right} y1={y(m)} y2={y(m)} className="grid" />
              <text x={PAD.left - 5} y={y(m) + 3} textAnchor="end">{m / 10}%</text>
            </g>
          ))}
          <text x={PAD.left} y={H - 4} textAnchor="start">{dayText(x0)}</text>
          <text x={W - PAD.right} y={H - 4} textAnchor="end">{dayText(x1)}</text>
          <polygon points={area} className="area" />
          <polyline points={line} className="line" fill="none" />
          <circle cx={x(x1)} cy={y(now)} r="3.5" className="dot" />
        </svg>
        <h3 title={wt('alarmLog.recentWhy')}>{wt('alarmLog.recent')}</h3>
        {changes.length === 0 ? <p className="muted">{wt('alarmLog.none')}</p> : (
          <ul className="alarm-changes" data-testid="alarm-changes">
            {changes.map((c) => {
              const news = state.diplomacy.events.filter((e) => e.day > c.from && e.day <= c.day).reverse();
              return (
                <li key={c.day}>
                  <div className="alarm-change-head">
                    <span className="alarm-date">{dayText(c.day)}</span>
                    <strong className={c.delta > 0 ? 'rise' : 'fall'} title={wt(c.delta > 0 ? 'alarmLog.rose' : 'alarmLog.fell', { n: points(Math.abs(c.delta)), to: points(c.milli) })}>
                      {c.delta > 0 ? '+' : '−'}{points(Math.abs(c.delta))}%
                    </strong>
                  </div>
                  {news.length === 0 ? <small className="muted">{wt('alarmLog.noNews')}</small> : news.map((e, i) => <small key={i}>{newsLine(state, e)}</small>)}
                </li>
              );
            })}
          </ul>
        )}
        <button onClick={onClose}>{wt('alarmLog.close')}</button>
      </section>
    </div>
  );
}
