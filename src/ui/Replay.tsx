import { useEffect, useMemo, useState } from 'react';
import { dateFromHour, formatDate, replayAt, replayHour, replayLength, type ReplayHistory } from '../sim';
import { st } from './lang/setup.en';

/**
 * Who holds each province at a moment of the replay, in the form the map takes occupied land
 * in: only provinces whose holder differs from the map's own owner are listed.
 */
export function replayControl(history: ReplayHistory, at: number, mapOwner: (province: number) => string): Record<number, string> {
  const holders = replayAt(history, at);
  const control: Record<number, string> = {};
  for (let p = 1; p < holders.length; p++) {
    const holder = holders[p]!;
    if (holder !== '' && holder !== mapOwner(p)) control[p] = holder;
  }
  return control;
}

const STEPS_PER_SECOND = [4, 12, 30];

/** The bar under the map while the replay plays: play and stop, a slider over the whole game, the date. */
export function ReplayBar({ history, at, onAt, onClose }: { history: ReplayHistory; at: number; onAt: (at: number) => void; onClose: () => void }) {
  const length = replayLength(history);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(1);
  useEffect(() => {
    if (!playing || length === 0) return;
    const timer = setInterval(() => onAt(-1), 1000 / STEPS_PER_SECOND[speed]!);
    return () => clearInterval(timer);
  }, [playing, speed, length]);
  // At the end it stops by itself.
  useEffect(() => { if (at >= length - 1) setPlaying(false); }, [at, length]);
  const date = useMemo(() => (length > 0 ? formatDate(dateFromHour(replayHour(history, at))) : ''), [history, at, length]);
  return (
    <div className="replay-bar panel" role="region" aria-label={st('replay.title')} data-testid="replay">
      <strong>{st('replay.title')}</strong>
      {length === 0 ? <span className="muted">{st('replay.empty')}</span> : (<>
        <button className={playing ? 'active' : ''} data-testid="replay-play" onClick={() => { if (!playing && at >= length - 1) onAt(0); setPlaying(!playing); }}>{st(playing ? 'replay.pause' : 'replay.play')}</button>
        <input type="range" min={0} max={length - 1} value={Math.min(at, length - 1)} aria-label={st('replay.slider')} title={st('replay.partWhy', { days: history.gapDays })} data-testid="replay-slider" onChange={(e) => { setPlaying(false); onAt(Number(e.target.value)); }} />
        <span className="replay-date" data-testid="replay-date">{date}</span>
        <label className="replay-speed">
          {st('replay.speed')}
          <select value={speed} onChange={(e) => setSpeed(Number(e.target.value))}>
            {STEPS_PER_SECOND.map((_, i) => <option key={i} value={i}>{i + 1}</option>)}
          </select>
        </label>
      </>)}
      <button className="primary" data-testid="replay-close" onClick={onClose}>{st('replay.close')}</button>
    </div>
  );
}
