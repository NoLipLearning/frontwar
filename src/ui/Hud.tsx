import { Brief3Icon } from './Brief3Icon';
import { brief3Url } from './brief3';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { MILLI, armyOfUnits, economyLedger, mandateFlow, resourceFlows, shipyardCount, sortedIds, stabilityOf, warSupportOf, type GameState, type LandData } from '../sim';
import { buyerText, mandateText, netText, resourceLines } from './flowText';
import type { Alert } from './alerts';
import { ArtIcon, ICONS } from './Art';
import { armyName, generalName } from './ArmiesPanel';
import { sound } from './audio/sound';
import type { EconomyTab } from './EconomyPanel';
import { ordinal, t, type TextKey } from './lang/en';
import { kt } from './TradeScreen';
import { locale } from './lang/language';
import { wt } from './lang/war.en';
import type { MapMode } from './map/renderer';
import { explain } from './PoliticsPanel';
import { Portrait } from './Portrait';
import { IconLabel, SkinIcon } from './SkinIcon';
import { keyLabel, useSettings, useSkinned, type KeyAction } from './settings';
import { INTEL_RULES, POLITICS_RULES, RULES } from './useGame';
import { countryName } from './names';

/**
 * The pieces of the game screen around the map (docs/ui-style.md, "The game screen"): the strip of
 * resources and the row of screen buttons in the top bar, the alerts beside them, the bar of armies
 * along the bottom, the map tools in the bottom right corner and the menu.
 */

/** A screen that opens on the left: the economy panel's own, the war room and multiplayer. '' is none. */
export type Screen = '' | EconomyTab | 'war' | 'mp' | 'research' | 'agenda' | 'supply' | 'ledger' | 'charts' | 'wiki';

/** Screens that need more room than the usual column: the width each takes (the rest of the map stays in view). */
export const WIDE_SCREENS: Partial<Record<Screen, string>> = { research: 'min(112rem, calc(100vw - 1rem))', agenda: 'min(100rem, calc(100vw - 1rem))', ledger: 'min(72rem, calc(100vw - 1rem))', charts: 'min(60rem, calc(100vw - 1rem))', wiki: 'min(62rem, calc(100vw - 1rem))' };

/** Screens opened from the utilities on the right of the top bar, with no button in the row: their icon, what they are for and the action whose key opens them. */
const UTILITY_SCREENS: Partial<Record<Screen, { icon: string; why: TextKey; key: KeyAction }>> = {
  ledger: { icon: 'ledger', why: 'ledger.openWhy', key: 'ledger' },
  charts: { icon: 'charts', why: 'app.chartsHint', key: 'charts' },
  wiki: { icon: 'help', why: 'wiki.openWhy', key: 'wiki' },
};

/** A button in the row of screens. `screens` are the tabs it holds (the first opens); none means the app handles it (a full-screen view). */
export interface ScreenButton {
  id: 'politics' | 'agenda' | 'research' | 'diplomacy' | 'trade' | 'construction' | 'production' | 'recruit' | 'command' | 'navy' | 'air' | 'intel' | 'decisions';
  screens: Screen[];
  icon: string;
  key: KeyAction;
}

/** The row of screens, in the order of their keys (Q W E R T Y U I, then the rest). */
export const SCREEN_BUTTONS: ScreenButton[] = [
  { id: 'politics', screens: ['politics'], icon: 'screen-politics', key: 'politics' },
  { id: 'research', screens: ['research'], icon: 'research', key: 'research' },
  { id: 'diplomacy', screens: ['diplomacy', 'peace'], icon: 'screen-diplomacy', key: 'diplomacy' },
  { id: 'trade', screens: ['resources'], icon: 'screen-trade', key: 'trade' },
  { id: 'construction', screens: ['construction'], icon: 'screen-construction', key: 'construction' },
  { id: 'production', screens: ['production', 'equipment'], icon: 'screen-production', key: 'production' },
  { id: 'recruit', screens: ['army'], icon: 'screen-recruit', key: 'recruit' },
  { id: 'command', screens: ['armies', 'war', 'supply'], icon: 'screen-command', key: 'warRoom' },
  { id: 'agenda', screens: ['agenda'], icon: 'agenda', key: 'agenda' },
  { id: 'navy', screens: ['navy'], icon: 'screen-navy', key: 'navy' },
  { id: 'air', screens: ['air'], icon: 'screen-air', key: 'air' },
  { id: 'intel', screens: ['intel'], icon: 'screen-intel', key: 'intel' },
  { id: 'decisions', screens: [], icon: 'decisions', key: 'decisions' },
];

/** The button a screen belongs to. */
export const buttonOf = (screen: Screen) => SCREEN_BUTTONS.find((b) => b.screens.includes(screen));

const tabName = (screen: Screen) => (screen === 'war' ? wt('war.title') : screen === 'mp' ? t('app.multiplayer') : (t as (k: TextKey) => string)(`tab.${screen}` as TextKey));

/** The row of screen buttons. `open` says which are showing; `count` puts a small figure on one. */
export function ScreenButtons({ open, onPress, count }: { open: (b: ScreenButton) => boolean; onPress: (b: ScreenButton) => void; count?: Partial<Record<ScreenButton['id'], ReactNode>> }) {
  const keys = useSettings().keys;
  return (
    <div className="hud-screens actions" role="toolbar" aria-label={wt('hud.screens')}>
      {SCREEN_BUTTONS.map((b) => (
        <button key={b.id} className={open(b) ? 'active' : ''} aria-pressed={open(b)} data-testid={`screen-${b.id}`} title={wt('hud.screenWhy', { name: wt(`hud.screen.${b.id}`), what: wt(`hud.screen.${b.id}.why`), key: keyLabel(keys[b.key]) })} onClick={() => { sound.play('click'); onPress(b); }}>
          <IconLabel icon={b.icon} keep={count?.[b.id]}>{wt(`hud.screen.${b.id}`)}</IconLabel>
          <kbd className="hud-key" aria-hidden="true">{keyLabel(keys[b.key])}</kbd>
        </button>
      ))}
    </div>
  );
}

/** Which banner picture (art brief 3) a screen shows, where its name is not already the banner's. */
const BANNERS: Record<string, string> = { politics: 'government', command: 'high-command', intel: 'intelligence', war: 'war-room', wiki: 'encyclopaedia' };

/** The top of a screen on the left: its name, a close button and, where its button holds more than one screen, tabs. */
export function ScreenHead({ screen, onScreen, extra }: { screen: Screen; onScreen: (screen: Screen) => void; extra?: ReactNode }) {
  const keys = useSettings().keys;
  const button = buttonOf(screen);
  const utility = UTILITY_SCREENS[screen];
  const tabs = button && button.screens.length > 1 ? button.screens : [];
  const banner = brief3Url(`banner-${BANNERS[screen] ?? BANNERS[button?.id ?? ''] ?? button?.id ?? screen}`);
  return (
    <div className="screen-top">
      <div className={`screen-head${banner ? ' has-banner' : ''}`} style={banner ? { backgroundImage: `linear-gradient(90deg, rgba(14, 17, 20, 0.88), rgba(14, 17, 20, 0.35)), url(${banner})` } : undefined}>
        {(button || utility) && <span className="screen-head-icon" aria-hidden="true"><SkinIcon name={button?.icon ?? utility!.icon} /></span>}
        <div className="screen-head-title">
          <h1>{button ? wt(`hud.screen.${button.id}`) : tabName(screen)}</h1>
          {button ? <small>{wt(`hud.screen.${button.id}.why`)}</small> : utility && <small>{t(utility.why, { key: keyLabel(keys[utility.key]) })}</small>}
        </div>
        {extra}
        {button && <kbd className="hud-key" aria-hidden="true">{keyLabel(keys[button.key])}</kbd>}
        {utility && <kbd className="hud-key" aria-hidden="true">{keyLabel(keys[utility.key])}</kbd>}
        <CloseButton onClose={() => onScreen('')} testid="screen-close" />
      </div>
      {tabs.length > 0 && (
        <div className="tabs" role="tablist">
          {tabs.map((id) => (
            <button key={id} role="tab" aria-selected={screen === id} className={screen === id ? 'active' : ''} onClick={() => onScreen(id)}>{tabName(id)}</button>
          ))}
        </div>
      )}
    </div>
  );
}

export function CloseButton({ onClose, testid }: { onClose: () => void; testid?: string }) {
  return <button className="close-x" onClick={onClose} aria-label={wt('hud.close')} title={wt('hud.closeWhy')} data-testid={testid}>✕</button>;
}

const compact = (n: number) => n.toLocaleString(locale(), { notation: 'compact', maximumFractionDigits: n >= 1_000_000 ? 2 : 1 });
const signed = (text: string, n: number) => (n > 0 ? `+${text}` : text);

/**
 * What the country has, always in view: Mandate, stability, war support, manpower, Workshops, Arsenals,
 * Shipyards and each raw material. Every figure lists its causes on hover and opens its screen on a click.
 */
export function ResourceStrip({ state, player, land, onScreen }: { state: GameState; player: string; land?: LandData; onScreen: (screen: Screen) => void }) {
  const me = state.countries[player];
  if (!me) return null;
  const item = (id: string, value: ReactNode, why: string, screen: Screen, icon?: ReactNode, tone = '') => (
    <button key={id} className={`hud-res ${tone}`} title={why} data-testid={`res-${id}`} onClick={() => onScreen(screen)}>
      {icon ?? (ICONS[id] ? <ArtIcon id={id} /> : null)}
      <span>{value}</span>
    </button>
  );
  const out: ReactNode[] = [];
  if (state.politics[player]) {
    const gain = mandateFlow(state, POLITICS_RULES, INTEL_RULES, player);
    const stability = stabilityOf(state, POLITICS_RULES, player);
    const support = warSupportOf(state, POLITICS_RULES, player);
    const pct = (milli: number) => `${Math.floor(milli / 10)}%`;
    out.push(item('mandate', <>{Math.floor(me.mandateMilli / MILLI)} <small className="delta">{signed((gain.totalMilli / MILLI).toFixed(1), gain.totalMilli)}</small></>, `${wt('hud.mandate', { n: (me.mandateMilli / MILLI).toFixed(1) })}\n${mandateText(state, gain.parts)}`, 'politics'));
    out.push(item('stability', pct(stability.totalMilli), `${wt('hud.stability', { n: pct(stability.totalMilli) })}\n${explain(stability, 'percent')}`, 'politics', undefined, stability.totalMilli < 400 ? 'bad' : ''));
    out.push(item('warSupport', pct(support.totalMilli), `${wt('hud.warSupport', { n: pct(support.totalMilli) })}\n${explain(support, 'percent')}`, 'politics'));
  } else {
    out.push(item('mandate', Math.floor(me.mandateMilli / MILLI), wt('hud.mandate', { n: (me.mandateMilli / MILLI).toFixed(1) }), 'politics'));
  }
  out.push(item('manpower', compact(me.manpower), wt('hud.manpower', { n: me.manpower.toLocaleString(locale()), recruitable: (me.recruitable ?? 0).toLocaleString(locale()) }), 'army'));
  const ledger = economyLedger(state, RULES, player);
  out.push(item('workshop', <>{ledger.idle} <small>/ {ledger.available}</small></>, [wt('hud.workshops', { all: ledger.workshops, needs: ledger.civilianNeeds, traded: ledger.traded, free: ledger.available, busy: ledger.assigned, idle: ledger.idle }), buyerText(state, player)].filter(Boolean).join('\n'), 'construction', undefined, ledger.idle > 0 ? 'warn' : ''));
  let arsenals = 0;
  for (const id in state.states) if (state.states[id]!.owner === player) arsenals += state.states[id]!.arsenals;
  out.push(item('arsenal', arsenals, wt('hud.arsenals', { n: arsenals, lines: me.production.length }), 'production', undefined, arsenals > 0 && me.production.length === 0 ? 'warn' : ''));
  out.push(item('shipyard', shipyardCount(state, player), wt('hud.shipyards', { n: shipyardCount(state, player) }), 'navy'));
  for (const r of resourceFlows(state, RULES, player, land)) {
    const name = (t as (k: TextKey) => string)(`resource.${r.resource}` as TextKey);
    out.push(item(r.resource, netText(r.netDaily), wt('hud.resource', { name, net: netText(r.netDaily), lines: resourceLines(r), stock: kt(r.stock) }), 'resources', undefined, r.netDaily < 0 ? (r.stock === 0 ? 'bad' : 'warn') : ''));
  }
  return <div className="hud-strip" data-testid="resource-strip" onWheel={(e) => { e.currentTarget.scrollLeft += e.deltaY; }}>{out}</div>;
}

/** Alerts that mean harm now; the others are reminders. */
const URGENT = new Set(['event', 'conference', 'supply', 'invaded', 'manpower', 'oil', 'rising', 'garrison', 'offers', 'battles']);
/** The picture on an alert, from the game's own icons. */
const ALERT_ICON: Record<string, string> = { research: 'research', workshops: 'workshop', arsenals: 'arsenal', manpower: 'manpower', oil: 'oil', agenda: 'mandate', garrison: 'fort', supply: 'infrastructure', loose: 'manpower', warGoal: 'mandate', idleArsenals: 'arsenal', equipment: 'steel', battles: 'fort', offers: 'mandate', shipyards: 'shipyard', mandateAdvisor: 'mandate', mandateLaw: 'mandate', mandateDecision: 'mandate' };

/** One small square per thing that needs the player, in the middle of the top bar. A click goes to where it is fixed. */
export function AlertRow({ alerts: all, onAlert }: { alerts: Alert[]; onAlert: (id: string) => void }) {
  // A right click hides an alert until what it says changes. Nothing is stored in the game.
  const [hidden, setHidden] = useState<string[]>([]);
  const alerts = all.filter((a) => !hidden.includes(`${a.id}|${a.text}`));
  if (alerts.length === 0) return null;
  return (
    <div className="hud-alerts" role="list" aria-label={wt('alerts.title')} data-testid="alert-row">
      {alerts.map((a, i) => (
        <button key={`${a.id}${i}`} role="listitem" className={`hud-alert${URGENT.has(a.id) ? ' urgent' : ''}`} title={`${a.text}\n${wt('hud.alertClick')}\n${wt('hud.alertHide')}`} aria-label={a.text} data-testid={`alert-${a.id}`} onContextMenu={(e) => { e.preventDefault(); setHidden((h) => [...h.slice(-30), `${a.id}|${a.text}`]); }} onClick={() => { sound.play('click'); onAlert(a.id); }}>
          {ALERT_ICON[a.id] ? <ArtIcon id={ALERT_ICON[a.id]!} /> : <span aria-hidden="true">!</span>}
        </button>
      ))}
    </div>
  );
}

/** The player's armies as a row of generals along the bottom. A click picks the army and opens its plans. */
export function ArmyBar({ state, player, armyId, picked = 0, onArmy, onNew }: { state: GameState; player: string; armyId: string; picked?: number; onArmy: (id: string, add: boolean) => void; onNew: () => void }) {
  const armies = sortedIds(state.armies).map((id) => state.armies[id]!).filter((a) => a.owner === player);
  // With more armies than fit, the row scrolls: the picked army is always brought into view.
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => { bar.current?.querySelector('.army-card.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [armyId]);
  const inArmy = armyOfUnits(state);
  let loose = 0;
  for (const id in state.units) if (state.units[id]!.owner === player && !inArmy.has(id)) loose++;
  if (armies.length === 0 && loose === 0) return null;
  return (
    <div ref={bar} className="army-bar" role="toolbar" aria-label={t('tab.armies')} data-testid="army-bar">
      {armies.map((a) => {
        const units = a.units.map((u) => state.units[u]).filter((u) => u !== undefined);
        const org = units.length > 0 ? Math.floor(units.reduce((n, u) => n + u.organisationMilli, 0) / units.length / 10) : 0;
        const fighting = units.some((u) => u.lastCombatHour >= 0 && u.lastCombatHour >= state.hour - 2);
        return (
          <button key={a.id} className={`army-card${a.id === armyId ? ' active' : ''}${fighting ? ' fighting' : ''}`} aria-pressed={a.id === armyId} data-testid="army-card"
            title={wt('hud.armyWhy', { army: armyName(a), general: generalName(a), n: a.units.length, org, plan: (t as (k: TextKey) => string)(`outliner.plan.${a.plan}` as TextKey) }) + (picked > 0 && a.id !== armyId ? `\n${wt('hud.armyPutWhy', { n: picked })}` : '')}
            onClick={(e) => { sound.play('select'); onArmy(a.id, e.shiftKey || e.ctrlKey || e.metaKey); }}>
            <Portrait name={generalName(a)} role={a.general.name ? undefined : 'general'} noTip />
            <span className="army-card-name">{wt('hud.armyCard', { n: ordinal(a.number), units: a.units.length })}</span>
            <span className="bar"><span style={{ width: `${org}%` }} /></span>
          </button>
        );
      })}
      <button className="army-card new" title={loose > 0 ? wt('hud.looseWhy', { n: loose }) : wt('hud.newArmyWhy', { n: loose })} data-testid="army-new" onClick={() => { sound.play('click'); onNew(); }}>
        <span className="army-plus" aria-hidden="true">+</span>
        <span className="army-card-name">{loose > 0 ? wt('hud.loose', { n: loose }) : wt('hud.newArmy')}</span>
      </button>
    </div>
  );
}

/** Bottom right corner: find, zoom and the map modes. With a picture skin the modes are a grid of icons; with the plain look, a list. */
export function MapTools({ modes, mode, onMode, onZoom, search }: { modes: MapMode[]; mode: MapMode; onMode: (mode: MapMode) => void; onZoom: (factor: number) => void; search?: ReactNode }) {
  const skinned = useSkinned();
  const modeKeys = t('map.modeKeys', { key: keyLabel(useSettings().keys.mapMode) });
  return (
    <div className="map-tools panel" data-testid="map-tools">
      <div className="map-tools-row">
        {search}
        <button className="tool" onClick={() => onZoom(1.5)} aria-label={t('map.zoomIn')} title={t('map.zoomIn')}>{skinned ? <SkinIcon name="zoom-in" /> : '+'}</button>
        <button className="tool" onClick={() => onZoom(1 / 1.5)} aria-label={t('map.zoomOut')} title={t('map.zoomOut')}>{skinned ? <SkinIcon name="zoom-out" /> : '−'}</button>
      </div>
      {skinned ? (
        <div className="modes" role="group" aria-label={t('map.mode')}>
          {modes.map((m) => (
            <button key={m} className={mode === m ? 'active' : ''} aria-pressed={mode === m} title={`${t(`map.mode.${m}`)}\n${modeKeys}`} data-testid={`mode-${m}`} onClick={() => { sound.play('click'); onMode(m); }}>
              <Brief3Icon id={`mapmode-${m}`} /><IconLabel icon={`mode-${m}`}>{t(`map.mode.${m}`)}</IconLabel>
            </button>
          ))}
        </div>
      ) : (
        <select aria-label={t('map.mode')} title={modeKeys} value={mode} onChange={(e) => { sound.play('click'); onMode(e.target.value as MapMode); }} data-testid="more-modes">
          {modes.map((m) => <option key={m} value={m}>{t(`map.mode.${m}`)}</option>)}
        </select>
      )}
    </div>
  );
}

/** The Menu button: saving, loading, settings and the things used once a session. It closes on a click outside. */
export function GameMenu({ children }: { children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  // Escape on a clear map opens and closes the menu (App sends this).
  useEffect(() => {
    const toggle = () => setOpen((now) => !now);
    window.addEventListener('frontwar:menu', toggle);
    return () => window.removeEventListener('frontwar:menu', toggle);
  }, []);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!(e.target as HTMLElement).closest('.game-menu')) setOpen(false);
    };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [open]);
  return (
    <div className="game-menu">
      <button className={`menu-open${open ? ' active' : ''}`} aria-expanded={open} data-testid="menu-open" title={wt('hud.menuWhy')} onClick={() => { sound.play('click'); setOpen(!open); }}>{wt('hud.menu')}</button>
      {open && <div className="panel menu-pop" role="menu" data-testid="menu">{children(() => setOpen(false))}</div>}
    </div>
  );
}

/** The ruler beside the flag in the top bar: portrait and, in the tooltip, who rules and in what office. */
export function LeaderChip({ state, player, onPress }: { state: GameState; player: string; onPress: () => void }) {
  const p = state.politics[player];
  const name = countryName(state, player);
  const who = p?.headOfGovernment || p?.headOfState || '';
  if (!p || !who) return null;
  const lines = [t('top.leader', { name: who, role: t(p.headOfGovernment ? 'top.leaderTitle.government' : 'top.leaderTitle.state'), country: name })];
  if (p.headOfGovernment && p.headOfState && p.headOfState !== p.headOfGovernment) lines.push(t('top.leader', { name: p.headOfState, role: t('top.leaderTitle.state'), country: name }));
  if (p.party) lines.push(p.party);
  return (
    <button className="leader-chip" onClick={onPress} title={lines.join('\n')} data-testid="leader-chip">
      <Portrait name={who} small />
    </button>
  );
}
