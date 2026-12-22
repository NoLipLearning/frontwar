import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { secondsPerDay } from '../net/protocol';
import { dateFromHour, formatDate } from '../sim';
import { sound } from './audio/sound';
import { t } from './lang/en';
import { Flag } from './Flag';
import { SkinIcon } from './SkinIcon';
import { keyLabel, useSettings, useSkinned } from './settings';

interface Props {
  hour: number;
  speed: number;
  /** Number of speeds, not counting pause. */
  speeds: number;
  /** The speed the play button goes back to. */
  resumeAt?: number;
  onSpeed: (speed: number) => void;
  /** True while this computer cannot keep up with the chosen speed. */
  lagging?: boolean;
  playerName: string;
  playerColour: [number, number, number] | undefined;
  /** The ID of the country played, which picks its drawn flag. */
  playerId: string;
  /** A click on the flag (opens the Government screen). */
  onFlag: () => void;
  /** Beside the flag: the ruler's portrait (a button that opens the Government screen too). */
  leader?: ReactNode;
  /** Top left, beside the flag: the strip of resources, and under it the row of screen buttons. */
  resources?: ReactNode;
  screens?: ReactNode;
  /** The middle: alerts. */
  alerts?: ReactNode;
  /** Beside the clock: Alarm. */
  alarm?: ReactNode;
  /** Under the clock: the small buttons (ledger, charts, help, sound, menu). */
  utilities?: ReactNode;
}

/**
 * The bar along the top, laid out as players of the genre expect: the flag of the country played with
 * its resources and the row of screens on the left, alerts in the middle, the game clock on the right.
 * The clock is the heart of a real-time-with-pause game, so it always shows whether time is running.
 */
export function TopBar({ hour, speed, speeds, onSpeed, resumeAt = 3, lagging, playerName, playerId, playerColour, onFlag, leader, resources, screens, alerts, alarm, utilities }: Props) {
  const [time, date] = formatDate(dateFromHour(hour)).split(', ');
  const paused = speed === 0;
  const skinned = useSkinned();
  const bar = useRef<HTMLElement>(null);
  // The bar grows onto more rows on narrow screens; screens below it read its height from --topbar-h.
  useEffect(() => {
    const el = bar.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    // The bar may be shrunk to fit (--bar-fit), which its own height does not count.
    const measure = () => document.documentElement.style.setProperty('--topbar-h', `${Math.ceil(el.offsetHeight * Number(getComputedStyle(el).zoom || 1))}px`);
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    window.addEventListener('resize', measure);
    return () => { observer.disconnect(); window.removeEventListener('resize', measure); };
  }, []);
  const keys = useSettings().keys;
  return (
    <header className="topbar" ref={bar}>
      <div className="nation">
        <button className="flag" onClick={onFlag} title={t('top.playing', { name: playerName })} data-testid="flag">
          <Flag id={playerId} colour={playerColour} className="flag-colour" />
          <span className="flag-name">{playerName}</span>
        </button>
        {leader}
      </div>
      <div className="hud-left">
        {resources}
        {screens}
      </div>
      <div className="hud-middle">{alerts}</div>
      <div className="hud-right">
        <div className="hud-clock-row">
          <div className={`clock${paused ? ' paused' : ''}`} data-testid="clock">
            <button
              className="clock-play"
              onClick={() => { sound.play('click'); onSpeed(paused ? resumeAt : 0); }}
              title={paused ? t('top.resume') : t('app.pauseHint', { key: keyLabel(keys.pause) })}
              aria-label={paused ? t('top.resume') : t('app.pause')}
            >
              {skinned ? <SkinIcon name={paused ? 'play' : 'pause'} /> : paused ? '▶' : '❚❚'}
            </button>
            <div className="clock-face" title={t('top.clockWhy', { pause: keyLabel(keys.pause), faster: keyLabel(keys.faster), slower: keyLabel(keys.slower) })}>
              <div className="date" data-testid="date">{date}</div>
              <div className="clock-sub">
                <span className="clock-hour">{time}</span>
                <span className="clock-state" title={lagging ? t('top.laggingHint') : undefined}>{paused ? t('top.paused') : lagging ? t('top.lagging', { n: speed }) : t('top.speed', { n: speed })}</span>
              </div>
            </div>
            <div className="speed" role="group" aria-label={t('top.speedGroup')}>
              <button className="speed-step" onClick={() => { sound.play('click'); onSpeed(Math.max(1, speed - 1)); }} title={t('top.slower')} aria-label={t('top.slower')}>{skinned ? <SkinIcon name="slower" /> : '−'}</button>
              {Array.from({ length: speeds }, (_, i) => i + 1).map((n) => (
                <button
                  key={n}
                  className={`speed-pip${speed >= n ? ' on' : ''}${speed === n ? ' active' : ''}`}
                  onClick={() => { sound.play('click'); onSpeed(n); }}
                  title={t('app.speedHint', { n, seconds: Math.round(secondsPerDay(n) * 10) / 10 })}
                  aria-label={t('app.speedHint', { n, seconds: Math.round(secondsPerDay(n) * 10) / 10 })}
                  aria-pressed={speed === n}
                />
              ))}
              <button className="speed-step" onClick={() => { sound.play('click'); onSpeed(Math.min(speeds, speed + 1)); }} title={t('top.faster')} aria-label={t('top.faster')}>{skinned ? <SkinIcon name="faster" /> : '+'}</button>
            </div>
          </div>
          {alarm}
        </div>
        <div className="hud-utilities actions">{utilities}</div>
      </div>
    </header>
  );
}

/** A speaker button that opens volume sliders. Settings are kept in the browser. */
export function SoundMenu() {
  const skinned = useSkinned();
  const settings = useSyncExternalStore((l) => sound.subscribe(l), () => sound.settings);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!(e.target as HTMLElement).closest('.sound-menu')) setOpen(false);
    };
    // Escape closes the sliders and nothing else.
    const escape = (e: KeyboardEvent) => {
      if (e.code === 'Escape') { e.stopImmediatePropagation(); e.preventDefault(); setOpen(false); }
    };
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', escape, true);
    return () => { window.removeEventListener('pointerdown', close); window.removeEventListener('keydown', escape, true); };
  }, [open]);
  const slider = (key: 'master' | 'effects' | 'music') => (
    <label className="sound-row">
      <span>{t(`sound.${key}`)}</span>
      <input
        type="range"
        min={0}
        max={100}
        value={Math.round(settings[key] * 100)}
        onChange={(e) => sound.update({ [key]: Number(e.target.value) / 100 })}
        onPointerUp={() => key === 'effects' && sound.play('select')}
      />
    </label>
  );
  return (
    <div className="sound-menu">
      <button
        className={`icon${settings.muted ? ' off' : ''}`}
        onClick={() => setOpen(!open)}
        onContextMenu={(e) => { e.preventDefault(); sound.update({ muted: !settings.muted }); }}
        title={t('sound.title')}
        aria-label={t('sound.title')}
        aria-expanded={open}
      >
        {skinned ? <SkinIcon name="sound" /> : settings.muted ? '🔇' : '🔊'}
      </button>
      {open && (
        <div className="panel sound-pop" role="dialog" aria-label={t('sound.title')}>
          <h2>{t('sound.title')}</h2>
          {slider('master')}
          {slider('effects')}
          {slider('music')}
          <label className="sound-row check">
            <input type="checkbox" checked={settings.muted} onChange={(e) => sound.update({ muted: e.target.checked })} />
            <span>{t('sound.mute')}</span>
          </label>
          {sound.nowPlaying && <p className="hint" title={sound.nowPlaying.licence}>{t('sound.nowPlaying', { title: sound.nowPlaying.title })}</p>}
          <p className="hint">{t('sound.about')}</p>
        </div>
      )}
    </div>
  );
}
