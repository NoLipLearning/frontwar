import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { secondsPerDay } from '../net/protocol';
import { dateFromHour, formatDate } from '../sim';
import { sound } from './audio/sound';
import { t } from './lang/en';
import type { MapMode } from './map/renderer';
import { IconLabel, SkinIcon } from './SkinIcon';
import { useSkinned } from './settings';

interface Props {
  hour: number;
  speed: number;
  /** Number of speeds, not counting pause. */
  speeds: number;
  onSpeed: (speed: number) => void;
  /** True while this computer cannot keep up with the chosen speed. */
  lagging?: boolean;
  playerName: string;
  playerColour: [number, number, number] | undefined;
  modes: MapMode[];
  mode: MapMode;
  onMode: (mode: MapMode) => void;
  onSave: () => void;
  onLoad: () => void;
  onNew: () => void;
  /** In a multiplayer game: loading and starting over are switched off. */
  online?: boolean;
  /** Extra buttons at the right end (multiplayer, screens). */
  extra?: ReactNode;
}

/**
 * The bar along the top: who you play, the game clock with its speed controls, map modes,
 * sound, and saving. The clock is the heart of a real-time-with-pause game, so it is the
 * largest thing here and always shows whether time is running.
 */
export function TopBar({ hour, speed, speeds, onSpeed, lagging, playerName, playerColour, modes, mode, onMode, onSave, onLoad, onNew, online, extra }: Props) {
  const [time, date] = formatDate(dateFromHour(hour)).split(', ');
  const paused = speed === 0;
  const skinned = useSkinned();
  const bar = useRef<HTMLElement>(null);
  // The bar wraps onto more rows on narrow screens; screens below it read its height from --topbar-h.
  useEffect(() => {
    const el = bar.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => document.documentElement.style.setProperty('--topbar-h', `${el.offsetHeight}px`));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return (
    <header className="topbar" ref={bar}>
      <div className="brand">FRONTWAR</div>
      {playerColour && (
        <div className="nation" title={t('top.playing', { name: playerName })}>
          <span className="nation-flag" style={{ background: `rgb(${playerColour.join(',')})` }} />
          <span className="nation-name">{playerName}</span>
        </div>
      )}

      <div className={`clock${paused ? ' paused' : ''}`} data-testid="clock">
        <button
          className="clock-play"
          onClick={() => { sound.play('click'); onSpeed(paused ? 3 : 0); }}
          title={paused ? t('top.resume') : t('app.pauseHint')}
          aria-label={paused ? t('top.resume') : t('app.pause')}
        >
          {skinned ? <SkinIcon name={paused ? 'play' : 'pause'} /> : paused ? '▶' : '❚❚'}
        </button>
        <div className="clock-face">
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

      <div className="modes" role="group" aria-label={t('map.mode')}>
        {modes.slice(0, MAIN_MODES).map((m) => (
          <button key={m} className={mode === m ? 'active' : ''} aria-pressed={mode === m} title={skinned ? t(`map.mode.${m}`) : t('map.modeKeys')} onClick={() => { sound.play('click'); onMode(m); }}>
            <IconLabel icon={`mode-${m}`}>{t(`map.mode.${m}`)}</IconLabel>
          </button>
        ))}
        <select className={modes.indexOf(mode) >= MAIN_MODES ? 'active' : ''} aria-label={t('map.moreModes')} title={t('map.modeKeys')} value={modes.indexOf(mode) >= MAIN_MODES ? mode : ''} onChange={(e) => { if (e.target.value) { sound.play('click'); onMode(e.target.value as MapMode); } }} data-testid="more-modes">
          <option value="">{t('map.moreModes')}</option>
          {modes.slice(MAIN_MODES).map((m) => <option key={m} value={m}>{t(`map.mode.${m}`)}</option>)}
        </select>
      </div>

      <div className="actions">
        <SoundMenu />
        <button title={skinned ? t('app.save') : undefined} onClick={onSave}><IconLabel icon="save">{t('app.save')}</IconLabel></button>
        <button disabled={online} title={online ? t('app.notInMultiplayer') : skinned ? t('app.load') : ''} onClick={onLoad}><IconLabel icon="load">{t('app.load')}</IconLabel></button>
        <button disabled={online} title={online ? t('app.notInMultiplayer') : skinned ? t('app.newGame') : ''} onClick={onNew}><IconLabel icon="new-game">{t('app.newGame')}</IconLabel></button>
        {extra}
      </div>
    </header>
  );
}

/** Map modes shown as buttons; the rest are in a list beside them. */
const MAIN_MODES = 6;

/** A speaker button that opens volume sliders. Settings are kept in the browser. */
function SoundMenu() {
  const skinned = useSkinned();
  const settings = useSyncExternalStore((l) => sound.subscribe(l), () => sound.settings);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!(e.target as HTMLElement).closest('.sound-menu')) setOpen(false);
    };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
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
          <p className="hint">{t('sound.about')}</p>
        </div>
      )}
    </div>
  );
}
