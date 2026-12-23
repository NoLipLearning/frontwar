import { brief3Url } from './brief3';
import type { MusicMood } from './audio/playlist';
import { language, locale } from './lang/language';
import { EventsPanel } from './EventsPanel';
import { replayAt, atWarAtAll, optionsOf, overlordOf } from '../sim';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { note } from './perf';
import { ArtIcon } from './Art';
import { StartScreen } from './StartScreen';
import { MILLI, TERRAINS, armyId as armyIdOf, afterBombing, formationRule, armyOfUnits, armyContacts, contactsOf, holders, operationPicture, reachOf, targetHopsOf, contactProvinces, estimate, intelContext, intelReport, type IntelField, type IntelReport, atWar, baseHolder, currentSeaBattles, findSeaPath, fleetSea, fleetSize, hoursToPort, currentBattles, dateFromHour, isAlive, findPath, formatDate, freeSlots, stateSlots, hoursToArrive, railStepsOf, sortedIds, supplyCapacityMilli, supplyKey, supplyLineOf, supplyTable, buildBlock, researchSlots, factionOf, areAllied, hasWarGoal, isJustifying, weatherOf, type Building } from '../sim';
import { IDEOLOGY_COLOURS, ideologyName } from './PoliticsPanel';
import { ArmyPanel, duration, unitName } from './ArmyPanel';
import { ArmiesPanel, armyName, type DrawMode } from './ArmiesPanel';
import { PickedPanel } from './PickedPanel';
import { EconomyPanel, type EconomyTab } from './EconomyPanel';
import { ReplayBar } from './Replay';
import { st } from './lang/setup.en';
import { replayLength } from '../sim';
import { NavyPanel } from './NavyPanel';
import { PeaceCard } from './PeaceCard';
import { lookAtPeace, peaceNews, type PeaceLook, type PeaceNews } from './peaceNews';
import { pt } from './lang/peace.en';
import { TerrainEffects } from './TerrainEffects';
import { SoundMenu, TopBar } from './TopBar';
import { AlertRow, ArmyBar, CloseButton, GameMenu, LeaderChip, MapTools, ResourceStrip, SCREEN_BUTTONS, ScreenButtons, ScreenHead, WIDE_SCREENS, type Screen, type ScreenButton } from './Hud';
import { StatePeople } from './StatePeople';
import { sound } from './audio/sound';
import { HoverCards } from './HoverCard';
import { Messages } from './Messages';
import { en as EN_KEYS, t, type TextKey } from './lang/en';
import { MapCanvas, type MapBase, type MapFleet, type MapHover, type MapPlan, type MapUnit } from './map/MapCanvas';
import type { LoadedWorld } from './map/loadWorld';
import { PATCHES, controlKey, countryColour, holdingOf, ownersKey, type Holding } from './map/holding';
import { NoWebGL, supplyColours as supplyPalette, TERRAIN_COLOURS, industryColour, peopleColour, supplyColour, type MapMode } from './map/renderer';
import { INTEL_RULES, RESEARCH_RULES, RULES, SPEED_HOURS_PER_SECOND, TERRAIN_RULES, useGame } from './useGame';
import { showEstimate } from './IntelPanel';
import { recordEquipment } from './equipmentHistory';
import { ALL_MODES, STATE_MODES, buildRoomColour, skyOf, type ModeContext } from './mapModes';
import { mapTip } from './mapTips';
import { ConfirmHost, askConfirm, confirming } from './confirm';
import { outcomeSeenOnOpen } from './shell';
import { Outliner } from './Outliner';
import { IconLabel } from './SkinIcon';
import { SearchBox, type SearchHit } from './SearchBox';
import { alertsFor } from './alerts';
import { FIRST_MOVES_DAYS, SET_UP, firstMoves } from './firstMoves';
import { checkAchievements } from './achievements';
import { autosaveStep, type AutosaveMark } from './autosave';
import { settings, keyLabel, useSettings } from './settings';
import { wt } from './lang/war.en';
import { at } from './lang/agendas.en';
import { Briefing, Encyclopaedia } from './Encyclopaedia';
import { bootDone, bootFail, bootStep, bootTip } from './boot';
import { ScreenBoundary } from './Crash';
import { MissingFile } from './fetchFile';
import { fetchScreens, lazyScreen } from './lazyScreen';
import { useFresh } from './useFresh';
import { CONVERSIONS, conversionDays, conversionWhy, conversionWork, convertsTo, toolName, toolOrder, type BuildTool } from './buildTool';
import { checkOrder, noticeMs, plainReason, refusalGate, tipFor as whyTip } from './refusals';
import { armyPick, fitIntoArmy, looseFormations, toggleGroup } from './selection';
import { countryName, byCountryName, livingCountries, mapNames } from './names';
import { CountryOptions } from './CountryOptions';

/** Screens whose code is not needed to start: fetched once the game is on the screen (lazyScreen.tsx). */
const AgendaPanel = lazyScreen(() => import('./AgendaPanel').then((m) => m.AgendaPanel));
const AlarmHistory = lazyScreen(() => import('./AlarmHistory').then((m) => m.AlarmHistory));
const ChartsScreen = lazyScreen(() => import('./ChartsScreen').then((m) => m.ChartsScreen));
const Console = lazyScreen(() => import('./Console').then((m) => m.Console));
const GameRulesPanel = lazyScreen(() => import('./GameRules').then((m) => m.GameRulesPanel));
const KeyHelp = lazyScreen(() => import('./KeyHelp').then((m) => m.KeyHelp));
const LedgerScreen = lazyScreen(() => import('./LedgerScreen').then((m) => m.LedgerScreen));
const ModsPanel = lazyScreen(() => import('./ModsPanel').then((m) => m.ModsPanel));
const MultiplayerPanel = lazyScreen(() => import('./MultiplayerPanel').then((m) => m.MultiplayerPanel));
const ResearchScreen = lazyScreen(() => import('./ResearchScreen').then((m) => m.ResearchScreen));
const SavesPanel = lazyScreen(() => import('./SavesPanel').then((m) => m.SavesPanel));
const SettingsPanel = lazyScreen(() => import('./SettingsPanel').then((m) => m.SettingsPanel));
const SupplyScreen = lazyScreen(() => import('./SupplyScreen').then((m) => m.SupplyScreen));
const WarRoomPanel = lazyScreen(() => import('./WarRoomPanel').then((m) => m.WarRoomPanel));

const MODES: MapMode[] = ALL_MODES;

/** Colours of the Diplomacy map mode, seen from the player's country. */
const RELATION_COLOURS: Record<'you' | 'faction' | 'friend' | 'enemy' | 'threat' | 'neutral', [number, number, number]> = {
  you: [222, 186, 74],
  faction: [70, 150, 90],
  friend: [120, 180, 200],
  enemy: [190, 55, 45],
  threat: [215, 130, 60],
  neutral: [125, 125, 120],
};

export function App() {
  // How long each redraw of the screens takes, from here to the end of the commit (window.frontwarPerf()).
  const renderStarted = performance.now();
  useLayoutEffect(() => note('screens', performance.now() - renderStarted));
  const refused = useRef<(text: string) => void>(() => {});
  const game = useGame((text) => refused.current(text));
  // A change of language, text size or contrast redraws every screen.
  useSettings();
  const [notice, setNotice] = useState({ text: '', bad: false });
  const [mode, setMode] = useState<MapMode>('political');
  const [decisionsOpen, setDecisionsOpen] = useState(false);
  const [alarmOpen, setAlarmOpen] = useState(false);
  const [selected, setSelected] = useState(0);
  const [loaded, setLoaded] = useState<LoadedWorld | null>(null);
  const [localPlayer, setLocalPlayer] = useState('DEU');
  /** The screen open on the left ('' for none): one at a time, as the row of screen buttons picks. */
  const [screen, setScreen] = useState<Screen>('');
  const [buildTool, setBuildTool] = useState<BuildTool | ''>('');
  const mpOpen = screen === 'mp';
  const zoom = useRef<((factor: number) => void) | null>(null);
  const [started, setStarted] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  /** The outliner stops above the messages and legend in the bottom right corner: their height is kept in --map-dock-h. */
  const mapDock = useRef<HTMLDivElement>(null);
  // Screens can send the player to another screen (the Government screen's Agenda slot, for one).
  useEffect(() => {
    const open = (e: Event) => { const to = (e as CustomEvent<string>).detail; if (typeof to === 'string') setScreen(to as Screen); };
    window.addEventListener('frontwar:screen', open);
    return () => window.removeEventListener('frontwar:screen', open);
  }, []);
  /** Whether anything is open or picked, for Escape. */
  const busy = useRef(false);
  const screenOpen = useRef(false);
  useEffect(() => {
    const dock = mapDock.current;
    if (!dock || typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(() => document.documentElement.style.setProperty('--map-dock-h', `${dock.offsetHeight}px`));
    watch.observe(dock);
    return () => watch.disconnect();
  }, []);
  // In multiplayer the country is the one picked in the lobby.
  const online = game.net !== null && game.net.started;
  const player = online ? game.net!.country : localPlayer;
  const setPlayer = online ? (id: string) => game.net!.pick(id) : setLocalPlayer;
  const [debugOpen, setDebugOpen] = useState(false);
  const [unitId, setUnitId] = useState('');
  /** Orders to march go by train where the way allows (`unit.move` with `rail`). */
  const [byTrain, setByTrain] = useState(false);
  const [fleetId, setFleetId] = useState('');
  /** Formations boxed on the map: orders go to all of them. Empty when one or none is picked. */
  const [picked, setPicked] = useState<string[]>([]);
  const [helpOpen, setHelpOpen] = useState(false);
  const [outcomeSeen, setOutcomeSeen] = useState(-1);
  const [armyId, setArmyId] = useState('');
  const [draw, setDraw] = useState<DrawMode>('none');
  const [pincerWith, setPincerWith] = useState('');
  const [draft, setDraft] = useState<(string | number)[]>([]);
  const [consoleOpen, setConsoleOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [savesOpen, setSavesOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  /** The moment of the replay on the map, or -1 while the game itself is shown. */
  const [replayAtStep, setReplayAtStep] = useState(-1);
  const [modsOpen, setModsOpen] = useState(false);
  const [outlinerOpen, setOutlinerOpen] = useState(true);
  /** The encyclopaedia page shown, '' for closed. */
  const [wikiPage, setWikiPage] = useState('basics');
  /** Closes the window lying over the game, if one is open, and says whether one was. */
  const closeWindow = useRef<() => boolean>(() => false);
  closeWindow.current = () => {
    if (helpOpen) setHelpOpen(false);
    else if (modsOpen) setModsOpen(false);
    else if (settingsOpen) setSettingsOpen(false);
    else if (savesOpen) setSavesOpen(false);
    else if (rulesOpen) setRulesOpen(false);
    else if (replayAtStep >= 0) setReplayAtStep(-1);
    else return false;
    return true;
  };
  const replayingRef = useRef(false);
  replayingRef.current = replayAtStep >= 0;
  /** True while a window or the start screen is up: keys other than Escape then do nothing to the game. */
  const keysHeld = useRef(false);
  keysHeld.current = (!started && !online) || savesOpen || rulesOpen || modsOpen || settingsOpen;
  // Pause and play again keeps the speed the game was running at.
  const lastSpeed = useRef(3);
  if (game.speed > 0) lastSpeed.current = game.speed;
  // The clock waits while Saved games is open, and goes on as it was when it is closed.
  const resumeSpeed = useRef(0);
  useEffect(() => {
    if (!savesOpen || online) return;
    resumeSpeed.current = game.speed;
    game.setSpeed(0);
    return () => { if (resumeSpeed.current > 0) game.setSpeed(resumeSpeed.current); };
  }, [savesOpen]);
  // A game that starts over the network has left the start screen behind.
  useEffect(() => { if (online) setStarted(true); }, [online]);
  // Whoever leaves a multiplayer game plays on alone as the country they had.
  useEffect(() => { if (online && player) setLocalPlayer(player); }, [online, player]);
  // Each game put on screen starts afresh: its own end screen, and on the start screen the newest save.
  useEffect(() => { setOutcomeSeen(outcomeSeenOnOpen(game.state.outcome, game.state.hour)); }, [game.gameNo]);
  useEffect(() => { if (!started) game.refreshNewest(); }, [started]);
  /** Opens a screen, or closes it when it is the one showing. */
  const toggleScreen = (id: Screen) => setScreen((now) => (now === id ? '' : id));
  const openWiki = (page: string) => { setWikiPage(page); setScreen('wiki'); };
  const [briefingFor, setBriefingFor] = useState('');
  /** The country whose first moves are being ticked off ('' when done with or in a loaded game), and the screens it has looked at. */
  const [movesFor, setMovesFor] = useState('');
  const [visited, setVisited] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => { if (movesFor && screen) setVisited((v) => (v.has(screen) ? v : new Set([...v, screen]))); }, [movesFor, screen]);
  const [focus, setFocus] = useState({ province: 0, n: 0 });
  // The loading screen (index.html) goes once there is a world to show; then the rest of the screens are fetched.
  useEffect(() => bootTip(wt('loading.tip', { tip: wt(`tip.${1 + Math.floor(Math.random() * 8)}`) })), []);
  const opened = game.ready && loaded !== null;
  useEffect(() => {
    if (!opened) return;
    bootDone();
    void fetchScreens();
  }, [opened]);
  const startWorkshops = useRef(0);
  game.setPlayer(player);

  // A surrender, a treaty or the end of the game pauses play and brings the news to the front.
  const seat = game.state.conferences.find((c) => c.seats.some((s) => s.country === player) && !c.seats.find((s) => s.country === player)!.demands);
  useEffect(() => {
    if (!seat) return;
    game.setSpeed(0);
    setScreen('peace');
    flash(t('war.surrendered', { name: countryName(game.state, seat.loser) }));
  }, [seat?.loser, seat?.openedHour]);
  // Your own surrender, the terms of a peace you were part of and the end of your country: the clock stops and a card says so.
  const [peaceCard, setPeaceCard] = useState<PeaceNews | null>(null);
  const peaceSeen = useRef<PeaceLook | null>(null);
  useEffect(() => {
    if (!started || !game.ready || game.watching || !game.state.countries[player]) { peaceSeen.current = null; setPeaceCard(null); return; }
    const news = peaceSeen.current ? peaceNews(peaceSeen.current, game.state, player, (p) => game.state.states[game.land?.state[p] ?? '']?.owner ?? '') : undefined;
    // A save opened over this game: its card has nothing to do with the new one.
    if (peaceSeen.current && (game.state.hour < peaceSeen.current.hour || peaceSeen.current.player !== player)) setPeaceCard(null);
    peaceSeen.current = lookAtPeace(game.state, player);
    if (!news) return;
    if (!online) game.setSpeed(0);
    setPeaceCard(news);
    sound.play(news.kind === 'settled' && news.role === 'winner' ? 'peace' : 'war');
  }, [Math.floor(game.state.hour / 24), game.state.conferences.length, game.state.peaceLog.at(-1)?.hour, player, started, game.ready, game.watching]);
  // A queued Agenda goal that could not start is dropped by the rules: say so, once.
  const dropped = game.state.agendas[player]?.skipped?.at(-1);
  const droppedSeen = useRef<string | null>(null);
  const droppedKey = dropped ? `${dropped.goal}|${dropped.day}` : '';
  useEffect(() => {
    // What was there when the game was loaded is not news.
    if (droppedSeen.current !== null && droppedKey !== droppedSeen.current && dropped) flash(at('agenda.skipped', { goal: at(`goal.${dropped.goal}`) }));
    droppedSeen.current = droppedKey;
  }, [droppedKey]);
  useEffect(() => { recordEquipment(game.state, player); }, [Math.floor(game.state.hour / 24), player]);
  useEffect(() => {
    if (game.state.outcome && game.state.outcome.hour !== outcomeSeen) game.setSpeed(0);
  }, [game.state.outcome?.hour]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // An "are you sure?" box takes the keys until it is answered.
      if (confirming()) return;
      // Typing in a box never moves the clock.
      const target = e.target as HTMLElement | null;
      // A tick box takes the space bar only, so the other keys still work after one is clicked.
      const tick = target?.tagName === 'INPUT' && ['checkbox', 'radio'].includes((target as HTMLInputElement).type);
      if (target && ((target.tagName === 'INPUT' && (!tick || e.code === 'Space')) || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA')) return;
      const keys = settings.get().keys;
      const plain = !e.ctrlKey && !e.metaKey && !e.altKey;
      // Holding a key down does not flick a toggle back and forth.
      if (e.repeat && e.code !== keys.faster && e.code !== keys.slower && e.code !== 'NumpadAdd' && e.code !== 'NumpadSubtract') return;
      if (e.code === 'Escape') {
        // A window over the game closes first, and alone.
        if (closeWindow.current()) return;
      }
      // On the start screen and in the other windows, the keys leave the game behind them alone.
      if (e.code !== 'Escape' && keysHeld.current) {
        if (e.code === keys.save || (e.code === 'KeyS' && (e.ctrlKey || e.metaKey))) e.preventDefault();
        return;
      }
      if (e.code === 'KeyZ' && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey) {
        // Ctrl+Z puts back the marches the last order replaced.
        e.preventDefault();
        undoOrder.current();
      } else if (e.code === 'KeyS' && (e.ctrlKey || e.metaKey) && !e.altKey) {
        // Ctrl+S saves, as in any other program.
        e.preventDefault();
        void game.save('quick').then((ok) => flash(ok ? t('app.saved') : t('saves.failed')));
      } else if (e.code === keys.console && settings.get().devTools) {
        e.preventDefault();
        setConsoleOpen((open) => !open);
      } else if (e.code === keys.charts && plain) {
        toggleScreen('charts');
      } else if (plain && SCREEN_BUTTONS.some((b) => keys[b.key] === e.code)) {
        pressScreen.current(SCREEN_BUTTONS.find((b) => keys[b.key] === e.code)!);
      } else if (e.code === keys.save && plain) {
        e.preventDefault();
        void game.save('quick').then((ok) => flash(ok ? t('app.saved') : t('saves.failed')));
      } else if (replayingRef.current && (e.code === keys.pause || e.code === keys.faster || e.code === keys.slower || /^(Digit[1-9]|NumpadAdd|NumpadSubtract)$/.test(e.code))) {
        // The game stands still while its replay is shown.
        e.preventDefault();
      } else if (e.code === keys.pause) {
        e.preventDefault();
        game.setSpeed(game.speed === 0 ? lastSpeed.current : 0);
      } else if (/^Digit[1-9]$/.test(e.code) && (e.ctrlKey || e.altKey || e.shiftKey) && !e.metaKey) {
        // Control groups: Ctrl (or Alt) + number keeps the picked formations; Shift + number picks them again.
        e.preventDefault();
        groupKey.current(Number(e.code.slice(5)), e.shiftKey && !e.ctrlKey && !e.altKey);
      } else if (plain && /^Digit[1-5]$/.test(e.code)) {
        game.setSpeed(Number(e.code.slice(5)));
      } else if (e.code === keys.faster || e.code === 'NumpadAdd') {
        game.setSpeed(Math.min(SPEED_HOURS_PER_SECOND.length - 1, game.speed + 1));
      } else if (e.code === keys.slower || e.code === 'NumpadSubtract') {
        game.setSpeed(Math.max(1, game.speed - 1));
      } else if ((e.code === keys.help || (e.code === 'Slash' && e.shiftKey)) && plain) {
        e.preventDefault();
        setHelpOpen((open) => !open);
      } else if (e.code === keys.idle && plain) {
        nextIdle.current();
      } else if (e.code === keys.home && plain) {
        // Home jumps to your capital.
        e.preventDefault();
        goHome.current();
      } else if (e.code === keys.ledger && plain) {
        toggleScreen('ledger');
      } else if (e.code === keys.outliner && plain) {
        setOutlinerOpen((open) => !open);
      } else if (e.code === keys.wiki && plain) {
        toggleScreen('wiki');
      } else if (e.code === keys.mapMode && !e.ctrlKey && !e.metaKey && !e.altKey) {
        setMode((m) => MODES[(MODES.indexOf(m) + (e.shiftKey ? MODES.length - 1 : 1)) % MODES.length]!);
      } else if ((e.code === 'KeyF' && (e.ctrlKey || e.metaKey)) || (e.code === keys.find && plain && !e.shiftKey)) {
        // Ctrl+F or / goes to the Find box of the map tools.
        const box = document.querySelector<HTMLInputElement>('.map-tools .search input');
        if (box) { e.preventDefault(); box.focus(); box.select(); }
      } else if (e.code === 'Escape') {
        // Escape lets go of whatever is open or picked; on a clear map it opens the game menu.
        if (!busy.current) { if (!keysHeld.current) window.dispatchEvent(new Event('frontwar:menu')); return; }
        setScreen('');
        setDecisionsOpen(false);
        setAlarmOpen(false);
        setSettingsOpen(false);
        setHelpOpen(false);
        if (!screenOpen.current) setBriefingFor(''); // the first moves come back when the screen over them closes
        setSelected(0);
        setUnitId('');
        setPicked([]);
        setFleetId('');
        setDraw('none');
        setBuildTool('');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [game]);

  /** A press on a screen button, or its key: opens it, or closes it when it is the one showing. */
  /** Control groups 1 to 9: formation IDs kept by Ctrl+number and recalled by Shift+number. Only the interface knows them. */
  const groups = useRef<Record<number, string[]>>({});
  const groupKey = useRef<(n: number, recall: boolean) => void>(() => {});
  groupKey.current = (n, recall) => {
    if (!recall) {
      const ids = group.length > 0 ? group.map((u) => u.id) : unitId ? [unitId] : [];
      if (ids.length === 0) { flash(t('select.none')); return; }
      groups.current[n] = ids;
      sound.play('click');
      flash(t('select.groupSaved', { n, count: ids.length }));
      return;
    }
    const alive = (groups.current[n] ?? []).filter((id) => game.state.units[id]?.owner === player);
    if (alive.length === 0) { sound.play('error'); flash(t('select.groupEmpty', { n })); return; }
    const same = alive.length === picked.length && alive.every((id) => picked.includes(id));
    setPicked(alive);
    setUnitId(alive[0]!);
    setFleetId('');
    setSelected(0);
    sound.play('select');
    // A second press of the same group shows where it stands.
    if (same) showPlace(game.state.units[alive[0]!]!.province);
    else flash(t('select.count', { n: alive.length }));
  };
  /** Picks the next formation of yours that is standing still outside any army, and shows it. */
  const nextIdle = useRef<() => void>(() => {});
  nextIdle.current = () => {
    const inArmy = armyOfUnits(game.state);
    const idle = sortedIds(game.state.units).filter((id) => { const u = game.state.units[id]!; return u.owner === player && u.path.length === 0 && !inArmy.has(id); });
    if (idle.length === 0) { flash(t('select.noIdle')); return; }
    const at = idle.indexOf(unitId);
    const id = idle[(at + 1) % idle.length]!;
    setPicked([]); setFleetId(''); setSelected(0); setUnitId(id);
    sound.play('select');
    showPlace(game.state.units[id]!.province);
    setSelected(0);
  };
  const undoOrder = useRef<() => void>(() => {});
  undoOrder.current = () => {
    const old = lastOrder.current;
    lastOrder.current = [];
    if (old.length === 0) { flash(t('army.nothingToUndo')); return; }
    let back = 0;
    for (const o of old) {
      const u = game.state.units[o.unit];
      if (!u || u.owner !== player) continue;
      // Steps already marched are gone from the old route.
      const path = [...o.path];
      while (path.length > 0 && path[0] === u.province) path.shift();
      const result = path.length > 0 ? game.issue({ type: 'unit.move', country: player, unit: o.unit, path }) : game.issue({ type: 'unit.stop', country: player, unit: o.unit });
      if (result.ok) back++;
    }
    sound.play(back > 0 ? 'order' : 'error');
    flash(back > 0 ? t('army.undone', { n: back }) : t('army.cannotUndo'));
  };
  const goHome = useRef<() => void>(() => {});
  goHome.current = () => showPlace(game.state.countries[player]?.capital ?? 0);
  const pressScreen = useRef<(b: ScreenButton) => void>(() => {});
  pressScreen.current = (b) => {
    if (b.id === 'decisions') setDecisionsOpen((open) => !open);
    else setScreen((now) => (b.screens.includes(now) ? '' : b.screens[0]!));
  };
  const screenShowing = (b: ScreenButton) => (b.id === 'decisions' ? decisionsOpen : b.screens.includes(screen));
  /** Where each alert is put right. */
  const onAlert = (id: string) => {
    if (id === 'event' || id === 'mandateDecision') setDecisionsOpen(true);
    else if (id === 'firstMoves') setBriefingFor(player);
    else if (id === 'offers') {
      setScreen('diplomacy');
      // The offers head the screen; a screen already open and scrolled down goes back to them.
      requestAnimationFrame(() => requestAnimationFrame(() => document.querySelector('[data-testid="diplomacy-offers"]')?.scrollIntoView({ block: 'nearest' })));
    }
    else if (id === 'supply') { setMode('supply'); setScreen('supply'); }
    else if ((id === 'battles' || id === 'invaded') && game.land) {
      // The map goes to the fighting, or to the first piece of your land that is lost.
      const hot = Object.values(game.state.units).find((u) => u.owner === player && u.lastCombatHour >= game.state.hour - 2 && u.lastCombatHour >= 0)?.province;
      const lost = Number(Object.keys(game.state.control).find((p) => game.state.control[Number(p)] !== player && game.state.states[game.land!.state[Number(p)] ?? '']?.owner === player) ?? 0);
      showPlace((id === 'battles' ? hot : lost) ?? 0);
      setScreen('war');
    }
    else setScreen(({ research: 'research', agenda: 'agenda', conference: 'peace', workshops: 'construction', arsenals: 'production', manpower: 'army', loose: 'armies', oil: 'resources', warGoal: 'diplomacy', idleArsenals: 'production', equipment: 'production', shipyards: 'navy', mandateAdvisor: 'politics', mandateLaw: 'politics' } as Record<string, Screen>)[id] ?? 'war');
  };
  const playerCountry = loaded?.world.countries.find((c) => c.id === player);
  /** A country's map colour. */
  const colourOf = (id: string) => (loaded && id ? countryColour(loaded.world, id) : undefined);
  /** Plays the game back on the map from its first day. The game itself stands still meanwhile. */
  const openReplay = () => {
    if (!online) game.setSpeed(0);
    setScreen('');
    setMode('political');
    setReplayAtStep(0);
  };
  const replaying = replayAtStep >= 0;
  // A replay knows who held each province, not who owned it: the map is painted by holder alone.
  const replayMap = useMemo((): Holding | null => {
    if (!replaying) return null;
    const holders = replayAt(game.replay, replayAtStep);
    return { holders, owners: holders };
  }, [replaying, replayAtStep, game.replay]);
  // Who holds and who owns every province, worked out again only when ground changes hands. The owners' list stays
  // the same object while no state changes owner, so the map keeps its country names through a moving front.
  const owned = game.land ? ownersKey(game.state) : '', occupied = game.land ? controlKey(game.state) : '';
  const lastHolding = useRef<{ owned: string; holding: Holding } | null>(null);
  const holding = useMemo(() => {
    if (!game.land || !owned) return undefined;
    const now = holdingOf(game.state, game.land);
    const last = lastHolding.current;
    const kept = last?.owned === owned ? { ...now, owners: last.holding.owners } : now;
    lastHolding.current = { owned, holding: kept };
    return kept;
  }, [owned, occupied, game.land]);
  const noticeTimer = useRef(0);
  /** The refusal just shown: a screen that repeats it in its own sentence keeps the look of a refusal. */
  const lastRefusal = useRef('');
  /** A short notice at the bottom of the screen. A new one takes the place of the last and gets its full time. */
  const flash = (text: string) => {
    window.clearTimeout(noticeTimer.current);
    setNotice({ text, bad: lastRefusal.current !== '' && text.includes(lastRefusal.current) });
    noticeTimer.current = window.setTimeout(() => { lastRefusal.current = ''; setNotice({ text: '', bad: false }); }, noticeMs(text));
  };
  const gate = useRef(refusalGate());
  // Every refused order of the player's ends here, so none fails without a word, whatever the screen does with it.
  refused.current = (text) => {
    lastRefusal.current = text;
    if (gate.current(text, performance.now())) sound.play('error');
    flash(text);
  };

  const province = loaded && selected > 0 ? loaded.world.provinces[selected - 1] : undefined;
  const state = province && loaded ? loaded.world.states[loaded.stateIndexOf[province.id]!] : undefined;
  const region = state ? game.state.states[state.id] : undefined;
  const owner = region ? game.state.countries[region.owner] : undefined;
  /** Who owns the selected state today. */
  const ownerId = region?.owner ?? state?.country ?? '';
  const industry = loaded ? loaded.world.states.map((s) => (game.state.states[s.id]?.workshops ?? 0) + (game.state.states[s.id]?.arsenals ?? 0)) : [];
  // Town lights on the night map: people per state, refreshed each game month.
  const lightsMonth = Math.floor(game.state.hour / (24 * 30));
  const lights = useMemo(() => (loaded ? loaded.world.states.map((s) => game.state.states[s.id]?.population ?? 0) : []), [loaded, lightsMonth, game.ready]);
  const peopleColours = loaded && mode === 'people' ? loaded.world.states.map((s) => peopleColour(game.state.states[s.id]?.population ?? 0)) : [];
  // Supply: worked out only while it is on screen.
  // While the clock runs the supply lines and the alerts are worked out about twice a second, not at every redraw; at once after an order and when paused.
  const nowKey = [game.state, game.land, player, game.orders, game.speed === 0 ? game.state.hour : -1];
  const supplyLines = useFresh(() => (game.land ? supplyTable(game.state, game.land) : undefined), nowKey);
  const seaLines = supplyLines ? [...supplyLines.values()].filter((l) => l.country === player && l.link === 'sea') : [];
  const supplyColours =
    loaded && game.land && supplyLines && mode === 'supply'
      ? loaded.world.states.map((s) =>
          supplyColour(supplyLines.get(supplyKey(player, s.id))?.supplyMilli, game.land!.rules.supply.lowSupplyMilli, supplyCapacityMilli(game.state, game.land!, player, s.id) / MILLI),
        )
      : [];
  // Ideology and Diplomacy map modes: one colour per state, from the owner's government or its ties to the player.
  const relationOf = (owner: string): keyof typeof RELATION_COLOURS => {
    if (owner === player) return 'you';
    if (atWar(game.state, player, owner)) return 'enemy';
    if (factionOf(game.state, player)?.members.includes(owner)) return 'faction';
    if (areAllied(game.state, player, owner)) return 'friend';
    if (hasWarGoal(game.state, owner, player) || isJustifying(game.state, owner, player)) return 'threat';
    return 'neutral';
  };
  if (loaded && (mode === 'ideology' || mode === 'diplomacy')) {
    const memo = new Map<string, [number, number, number]>();
    supplyColours.push(
      ...loaded.world.states.map((s) => {
        const owner = game.state.states[s.id]?.owner ?? s.country;
        let colour = memo.get(owner);
        if (!colour) {
          colour = mode === 'ideology' ? IDEOLOGY_COLOURS[game.state.politics[owner]?.ideology ?? ''] ?? [128, 128, 128] : RELATION_COLOURS[relationOf(owner)];
          memo.set(owner, colour);
        }
        return colour;
      }),
    );
  }
  const stateName = (id: string) => loaded?.world.states.find((s) => s.id === id)?.name ?? id;
  const canBuild = (building: Building) =>
    region ? checkOrder(game.state, { type: 'construction.add', country: player, state: region.id, building }, RULES, game.land) : { ok: false as const, reason: '' };

  // Intelligence: how well the player can count foreign forces. Close up, formations are always seen.
  const intelCtx = game.land && game.state.countries[player] ? intelContext(game.state, game.land, player) : undefined;
  const reports = new Map<string, IntelReport>();
  const intelOn = (country: string): IntelReport | undefined => {
    if (!intelCtx || country === player) return undefined;
    let r = reports.get(country);
    if (!r) reports.set(country, (r = intelReport(game.state, INTEL_RULES, intelCtx, player, country)));
    return r;
  };
  // Map modes coloured state by state (src/ui/mapModes.ts).
  const stateMode = STATE_MODES[mode];
  const modeContext: ModeContext = { state: game.state, land: game.land, player, intelOn };
  if (loaded && stateMode) supplyColours.push(...loaded.world.states.map((s) => stateMode.colour(s.id, modeContext)));
  // With the build tool armed the map shows where there is room, whatever map mode is chosen.
  const building = screen === 'construction' && buildTool && game.land && loaded ? buildTool : '';
  const mapMode: MapMode = building ? 'build' : mode;
  if (building) supplyColours.splice(0, supplyColours.length, ...loaded!.world.states.map((s) => buildRoomColour(game.state, RULES, game.land!, player, s.id, building)));
  const blurred = (country: string, field: IntelField) => (intelOn(country)?.levels[field] ?? 100) < INTEL_RULES.contactBlurBelow;
  const contact = game.land && intelCtx ? contactProvinces(game.state, game.land, player) : new Set<number>();
  const ownSeas = new Set(sortedIds(game.state.fleets).map((id) => game.state.fleets[id]!).filter((f) => f.owner === player && f.sea > 0).map((f) => f.sea));

  // Armies: what stands where, the selected formation and its orders.
  // Another country's formation stays open to view only while it can be made out: the panel shows its exact strength.
  const chosen = game.state.units[unitId];
  const unit = chosen && (chosen.owner === player || contact.has(chosen.province) || !blurred(chosen.owner, 'army')) ? chosen : undefined;
  screenOpen.current = screen !== '';
  busy.current = Boolean(helpOpen || screen || decisionsOpen || alarmOpen || settingsOpen || briefingFor || selected || unitId || picked.length || fleetId || draw !== 'none' || buildTool);
  const everyoneHere = selected > 0 ? sortedIds(game.state.units).map((id) => game.state.units[id]!).filter((u) => u.province === selected) : [];
  const unseenHere = (u: { owner: string }) => !contact.has(selected) && blurred(u.owner, 'army');
  const here = everyoneHere.filter((u) => !unseenHere(u));
  const foreignHere = [...new Set(everyoneHere.filter(unseenHere).map((u) => u.owner))].sort().map((owner) => {
    const level = intelOn(owner)?.levels.army ?? 0;
    const n = everyoneHere.filter((u) => u.owner === owner).length;
    const name = countryName(game.state, owner);
    return { owner, text: t('intel.foreignHere', { name, n: showEstimate(estimate(INTEL_RULES, n, level, `${player}|${owner}|here${selected}`, game.state.hour)) }), why: t('intel.foreignHereWhy', { name, level }) };
  });
  const placeName = (id: number) => (loaded ? loaded.world.states[loaded.stateIndexOf[id]!]?.name ?? '' : '');
  // The boxed formations that are still alive and the player's.
  const group = picked.map((id) => game.state.units[id]).filter((u) => u !== undefined && u.owner === player) as NonNullable<typeof unit>[];
  const pickedSet = new Set(group.map((u) => u.id));
  const stacks = new Map<number, MapUnit>();
  if (loaded) {
    for (const id of sortedIds(game.state.units)) {
      const u = game.state.units[id]!;
      const stack = stacks.get(u.province);
      const unseen = u.owner !== player && !contact.has(u.province) && blurred(u.owner, 'army');
      if (stack) {
        stack.hidden ||= unseen;
        stack.organisation! += u.organisationMilli / MILLI;
        stack.strength! += u.strengthMilli / MILLI;
        stack.count += 1;
        stack.selected ||= u.id === unitId || pickedSet.has(u.id);
        stack.marching ||= u.path.length > 0;
      } else {
        const colour = countryColour(loaded.world, u.owner);
        // Counters are a shade darker than the country, so they stand out on its own ground.
        stacks.set(u.province, { province: u.province, count: 1, colour: [colour[0] * 0.62, colour[1] * 0.62, colour[2] * 0.62].map(Math.round) as [number, number, number], formation: (game.land && formationRule(game.state, game.land, u.formation)?.unitType) || 'infantry', selected: u.id === unitId || pickedSet.has(u.id), marching: u.path.length > 0, hidden: unseen, organisation: u.organisationMilli / MILLI, strength: u.strengthMilli / MILLI });
      }
    }
  }
  const mapUnits = [...stacks.values()].map((s) => ({ ...s, organisation: s.organisation! / s.count, strength: s.strength! / s.count }));
  const route = unit && unit.path.length > 0 ? [unit.province, ...unit.path] : [];
  // Fleets: the selected one, those at sea by zone, and sea battles.
  const fleet = game.state.fleets[fleetId];
  const seaSelected = selected < 0 ? -selected : 0;
  const seaName = (id: number) => loaded?.world.seas[id - 1]?.name ?? '';
  const fleetsHere = seaSelected > 0 ? sortedIds(game.state.fleets).map((id) => game.state.fleets[id]!).filter((f) => f.sea === seaSelected) : [];
  const atSea = new Map<string, MapFleet>();
  if (loaded) {
    for (const id of sortedIds(game.state.fleets)) {
      const f = game.state.fleets[id]!;
      if (f.sea === 0) continue;
      const key = `${f.sea}|${f.owner}`;
      const entry = atSea.get(key);
      if (entry) {
        entry.ships += fleetSize(f);
        entry.selected ||= f.id === fleetId;
        entry.sailing ||= f.path.length > 0;
      } else {
        atSea.set(key, { sea: f.sea, ships: fleetSize(f), colour: countryColour(loaded.world, f.owner), selected: f.id === fleetId, sailing: f.path.length > 0, hidden: f.owner !== player && !ownSeas.has(f.sea) && blurred(f.owner, 'navy') });
      }
    }
  }
  const seaBattles = game.land ? currentSeaBattles(game.state, game.land) : [];
  const seaBattle = seaBattles.find((b) => (fleet && fleet.sea === b.sea) || b.sea === seaSelected);
  const seaRoute = fleet && fleet.sea > 0 && fleet.path.length > 0 ? [fleet.sea, ...fleet.path] : [];
  const sail = (sea: number) => {
    if (!fleet || !game.land) return;
    if (fleet.owner !== player) return (sound.play('error'), flash(t('fleet.notYours')));
    const path = findSeaPath(game.land, fleetSea(game.land, fleet), sea);
    if (!path) return (sound.play('error'), flash(t('fleet.noRoute')));
    const result = game.issue({ type: 'fleet.sail', country: player, fleet: fleet.id, path });
    sound.play(result.ok ? 'order' : 'error');
    flash(result.ok ? t('army.ordered', { time: duration(hoursToPort(game.land, fleet)) }) : result.reason);
  };
  const pickFleet = (id: string) => {
    sound.play('select');
    setFleetId(id === fleetId ? '' : id);
    setUnitId('');
  };
  /** Opens Diplomacy with the owner of the land at a province in hand, when that is another country. */
  const openCountryAt = (id: number, selectedAlready = false) => {
    const owner = game.land && id > 0 ? game.state.states[game.land.state[id] ?? '']?.owner : undefined;
    if (!owner || owner === player) return;
    if (!selectedAlready) setSelected(id);
    setScreen('diplomacy');
  };
  /** The marches the last order replaced, so Ctrl+Z can put them back. Interface only; the order itself stays a command. */
  const lastOrder = useRef<{ unit: string; path: number[] }[]>([]);
  /** A march order, by train when that is chosen and the way allows; on foot otherwise. */
  const moveOrder = (u: { id: string; owner: string }, path: number[]) => {
    const rail = byTrain && game.land && game.land.rules.redeploy && railStepsOf(game.state, game.land, u.owner, path) > 0;
    return game.issue({ type: 'unit.move', country: u.owner, unit: u.id, path, ...(rail ? { rail: true } : {}) });
  };
  const march = (target: number) => {
    // A right-click on the sea is an order for the selected fleet; on a naval base of its country, to enter port there.
    if (target < 0) return sail(-target);
    // Nothing to order: a right-click on another country's land opens its diplomacy view, as a left-click does.
    if (!unit && !fleet && group.length <= 1) return void openCountryAt(target);
    if (fleet && !unit && group.length <= 1 && game.land && game.state.navalBases[target] === undefined) return (sound.play('error'), flash(wt('refuse.fleetOnLand')));
    if (fleet && !unit && game.land && game.state.navalBases[target] !== undefined) {
      const result = game.issue({ type: 'fleet.rebase', country: player, fleet: fleet.id, base: target });
      sound.play(result.ok ? 'order' : 'error');
      return flash(result.ok ? t('army.ordered', { time: duration(hoursToPort(game.land, fleet)) }) : result.reason);
    }
    // A box of formations: every one of them marches to the place clicked.
    if (group.length > 1 && game.land) {
      lastOrder.current = group.map((u) => ({ unit: u.id, path: [...u.path] }));
      let sent = 0, why = '';
      for (const u of group) {
        if (u.province === target) { why ||= wt('refuse.alreadyThere'); continue; }
        const path = findPath(game.state, game.land, u.owner, u.formation, u.province, target);
        const result = path ? moveOrder(u, path) : { ok: false as const, reason: t('army.noRoute') };
        if (result.ok) sent++;
        else why ||= result.reason;
      }
      sound.play(sent > 0 ? 'order' : 'error');
      return flash(sent > 0 ? t('select.sent', { n: sent }) : t('select.noneCould', { why }));
    }
    if (!unit || !game.land) return;
    if (target === unit.province) return flash(wt('refuse.alreadyThere'));
    if (unit.owner !== player) return (sound.play('error'), flash(t('army.notYours')));
    const path = findPath(game.state, game.land, unit.owner, unit.formation, unit.province, target);
    if (!path) return (sound.play('error'), flash(t('army.noRoute')));
    lastOrder.current = [{ unit: unit.id, path: [...unit.path] }];
    const result = moveOrder(unit, path);
    sound.play(result.ok ? 'order' : 'error');
    const onFoot = byTrain && (unit.railSteps ?? 0) === 0;
    flash(result.ok ? t(onFoot ? 'army.orderedOnFoot' : 'army.ordered', { time: duration(hoursToArrive(game.land, unit, game.state)) }) : result.reason);
  };
  // Naval bases, each in the colour of whoever holds it, with the ships in port.
  const shipsAt = new Map<number, number>();
  for (const id of sortedIds(game.state.fleets)) {
    const fleet = game.state.fleets[id]!;
    shipsAt.set(fleet.base, (shipsAt.get(fleet.base) ?? 0) + fleetSize(fleet));
  }
  const mapBases: MapBase[] = [];
  if (loaded && game.land) {
    for (const key of Object.keys(game.state.navalBases)) {
      const p = Number(key);
      const holder = baseHolder(game.state, game.land.state, p);
      mapBases.push({ province: p, ships: shipsAt.get(p) ?? 0, colour: holder ? countryColour(loaded.world, holder) : [90, 110, 130], hidden: !!holder && holder !== player && blurred(holder, 'navy') });
    }
    // Airfields, each on the largest province of its state, with the aircraft based there.
    const planesAt = new Map<string, number>();
    for (const id of sortedIds(game.state.wings)) {
      const wing = game.state.wings[id]!;
      planesAt.set(wing.base, (planesAt.get(wing.base) ?? 0) + wing.planes);
    }
    for (const id of sortedIds(game.state.airfields)) {
      const provinces = game.land.provincesOfState[id] ?? [];
      if (provinces.length === 0) continue;
      const heart = provinces.reduce((best, p) => (loaded.world.provinces[p - 1]!.area > loaded.world.provinces[best - 1]!.area ? p : best));
      const owner = game.state.states[id]?.owner;
      mapBases.push({ province: heart, ships: planesAt.get(id) ?? 0, air: true, colour: owner ? countryColour(loaded.world, owner) : [90, 110, 130], hidden: !!owner && owner !== player && blurred(owner, 'air') });
    }
  }
  const baseName = (p: number) => game.baseNames.find((b) => b.province === p)?.name ?? placeName(p);
  const battles = game.land ? currentBattles(game.state, game.land) : [];
  // How each battle goes for the player: their side's share of the organisation left on the field.
  const battleOdds = battles.map((b) => {
    const left = (ids: string[]) => ids.reduce((n, id) => n + (game.state.units[id]?.organisationMilli ?? 0), 0);
    const mineAttack = b.attackers.engaged.some((id) => game.state.units[id]?.owner === player);
    const mineDefend = b.defenders.engaged.some((id) => game.state.units[id]?.owner === player);
    if (!mineAttack && !mineDefend) return -1;
    const a = left([...b.attackers.engaged, ...b.attackers.reserve]), d = left([...b.defenders.engaged, ...b.defenders.reserve]);
    const share = a + d > 0 ? Math.round(((mineAttack ? a : d) * 100) / (a + d)) : 50;
    return Math.max(0, Math.min(99, share));
  });
  const battle = battles.find((b) => unit && (b.attackers.engaged.includes(unit.id) || b.attackers.reserve.includes(unit.id) || b.province === unit.province))
    ?? battles.find((b) => b.province === selected);
  // A rumble of guns when a new battle starts somewhere the player is fighting.
  const battleCount = useRef(0);
  const ownBattles = battles.filter((b) => [...b.attackers.engaged, ...b.defenders.engaged].some((id) => game.state.units[id]?.owner === player)).length;
  useEffect(() => {
    if (ownBattles > battleCount.current) sound.play('battle');
    battleCount.current = ownBattles;
  }, [ownBattles]);
  const occupier = selected > 0 ? game.state.countries[game.state.control[selected] ?? ''] : undefined;
  // Armies and Operations: drawing plans on the map, and the plans to show.
  const army = game.state.armies[armyId]?.owner === player ? game.state.armies[armyId] : undefined;
  const startDraw = (next: DrawMode) => {
    setDraw(next);
    setDraft(next === 'sector' && army ? [...army.sector] : next === 'line' && army ? [...army.line] : next === 'fallback' && army ? [...(army.fallback ?? [])] : []);
  };
  const finishDraw = () => {
    if (army && draw === 'sector') {
      const r = game.issue({ type: 'army.front', country: player, army: army.id, enemy: army.enemy, sector: draft as string[] });
      flash(r.ok ? t('ops.frontSet') : r.reason);
      // Refused: what was drawn stays, to be put right.
      if (!r.ok) return;
    } else if (army && draw === 'line') {
      const r = game.issue({ type: 'army.line', country: player, army: army.id, provinces: draft as number[] });
      flash(r.ok ? t('ops.frontSet') : r.reason);
      if (!r.ok) return;
    } else if (army && draw === 'fallback') {
      const r = game.issue({ type: 'army.fallback', country: player, army: army.id, provinces: draft as number[] });
      flash(r.ok ? t('ops.fallbackSet') : r.reason);
      if (!r.ok) return;
    }
    setDraw('none');
  };
  const toggle = (item: string | number) => setDraft((list) => (list.includes(item) ? list.filter((x) => x !== item) : [...list, item]));
  const pick = (id: number, add = false) => {
    if (id < 0 && (draw !== 'none' || (buildTool && screen === 'construction'))) return (sound.play('error'), flash(wt('refuse.clickLand')));
    if (draw !== 'none' && army && game.land && id > 0) {
      if (draw === 'sector') toggle(game.land.state[id]!);
      else if (draw === 'line' || draw === 'fallback') toggle(id);
      else if (draw === 'landing') {
        // The army's landing plan: its formations gather in the nearest port and sail together for the coast clicked.
        const r = game.issue({ type: 'army.invade', country: player, army: army.id, target: id });
        sound.play(r.ok ? 'order' : 'error');
        flash(r.ok ? wt('landing.planned', { n: army.units.length }) : wt('landing.none', { why: r.reason }));
        // Refused: the next click can pick a better place.
        if (r.ok) setDraw('none');
      } else if (draw === 'pincer') {
        const r = game.issue({ type: 'army.pincer', country: player, armies: [army.id, pincerWith], target: id });
        sound.play(r.ok ? 'order' : 'error');
        flash(r.ok ? t('ops.pincerSet') : r.reason);
        if (r.ok) setDraw('none');
      } else {
        const r = game.issue({ type: 'army.arrow', country: player, army: army.id, target: id, style: army.style });
        flash(r.ok ? t('ops.arrowSet') : r.reason);
        if (r.ok) setDraw('none');
      }
      return;
    }
    // Construction's build tool: every click on the map queues the picked building in that state.
    if (buildTool && screen === 'construction' && game.land && id > 0) {
      const target = game.land.state[id]!;
      const r = game.issue(toolOrder(buildTool, player, target));
      sound.play(r.ok ? 'build' : 'error');
      flash(r.ok ? t('construct.queued', { building: toolName(buildTool), state: stateName(target) }) : r.reason);
      return;
    }
    setSelected(id);
    // A click on your own counters picks the formations there (the first of them for the side panel); a click
    // anywhere else lets go of the formations that were picked.
    const here = id > 0 ? sortedIds(game.state.units).filter((u) => game.state.units[u]!.owner === player && game.state.units[u]!.province === id) : [];
    // Shift (or Ctrl) and a click adds the formations there to what is picked, or takes them out when all are in already.
    if (add && here.length > 0) {
      const now = picked.length > 0 ? picked.filter((u) => game.state.units[u]?.owner === player) : unitId && game.state.units[unitId]?.owner === player ? [unitId] : [];
      const next = toggleGroup(now, here);
      setPicked(next.length > 1 ? next : []);
      setUnitId(next[0] ?? '');
      setFleetId('');
      sound.play(next.length > 0 ? 'select' : 'click');
      if (next.length > 1) flash(t('select.count', { n: next.length }));
      return;
    }
    if (here.length > 0) {
      setPicked(here.length > 1 ? here : []);
      setUnitId(here[0]!);
      setFleetId('');
      sound.play('select');
      return;
    }
    if (unit || picked.length > 0) { setUnitId(''); setPicked([]); }
    // With nothing picked, another country's land opens its diplomacy view (the country in hand), like the genre's
    // usual click on a foreign country. Only when no other screen is using map clicks.
    if (!fleet && (!screen || screen === 'diplomacy')) openCountryAt(id, true);
  };
  /** Puts formations of yours into an army, as many as it has room for, and says how it went. */
  const putInArmy = (army: string, ids: string[]) => {
    const a = game.state.armies[army];
    if (!a || !game.land) return;
    const fit = fitIntoArmy(game.state, game.land, army, ids);
    if (fit.units.length === 0) {
      sound.play('error');
      return flash(fit.left > 0 ? wt('select.armyFull', { army: armyName(a) }) : wt('select.alreadyIn', { army: armyName(a) }));
    }
    const r = game.issue({ type: 'army.assign', country: player, army, units: fit.units });
    sound.play(r.ok ? 'confirm' : 'error');
    if (!r.ok) return flash(r.reason);
    flash(fit.left > 0 ? wt('select.putSomeDone', { army: armyName(a), n: fit.units.length, left: fit.left }) : wt('select.putDone', { army: armyName(a), n: fit.units.length }));
  };
  /** A double click on a counter picks every formation of its army, or all of yours in that place when it has none. */
  /** A double click: every formation of yours of the same kind as the one clicked, wherever it stands on the screen. */
  const pickSameKind = (id: number, visible: (province: number) => boolean) => {
    const first = sortedIds(game.state.units).find((u) => game.state.units[u]!.owner === player && game.state.units[u]!.province === id);
    if (!first) return;
    const kind = game.state.units[first]!.formation;
    const all = sortedIds(game.state.units).filter((u) => { const x = game.state.units[u]!; return x.owner === player && x.formation === kind && visible(x.province); });
    setPicked(all);
    setUnitId(all[0] ?? '');
    setFleetId('');
    sound.play('select');
    flash(t('select.count', { n: all.length }));
  };
  const mapPlans: MapPlan[] = [];
  let marks: number[] = [];
  const ops = game.land?.rules.operations;
  const shownArmies = game.land && ops ? sortedIds(game.state.armies).map((id) => game.state.armies[id]!).filter((a) => a.owner === player && (a.plan !== 'none' || (a.id === armyId && draw === 'line'))) : [];
  if (game.land && ops && shownArmies.length > 0) {
    const land = game.land;
    const held = holders(game.state, land);
    const contacts = armyContacts(game.state, land, held, player);
    for (const a of shownArmies) {
      const drafting = a.id === armyId && draw !== 'none' && draw !== 'arrow' && draw !== 'pincer';
      const shown = drafting && draw === 'sector' ? { ...a, sector: draft as string[] } : drafting && draw === 'line' ? { ...a, plan: 'line' as const, line: draft as number[], target: 0 } : a;
      const hops = shown.target ? targetHopsOf(land, shown.target, ops.targetSearchDepth) : undefined;
      // Only the parts of the line the army can get to, as it will carry the plan out.
      const picture = operationPicture(game.state, land, shown, held, contacts, hops, shown.plan === 'line' ? undefined : reachOf(game.state, land, shown, held));
      const far = (p: number) => (hops && hops[p]! >= 0 ? hops[p]! : 1 << 20);
      const from = !hops ? [] : picture.spearhead.length > 0 ? picture.spearhead : [...picture.front].sort((x, y) => far(x) - far(y) || x - y).slice(0, 3);
      mapPlans.push({ pairs: picture.contacts.map((c) => [c.own, c.foe]), line: shown.plan === 'line' ? shown.line : [], from, to: shown.target, selected: a.id === armyId || a.pincer === armyId, executing: a.executing, pincer: a.pincer ? { id: a.id, partner: a.pincer } : undefined });
    }
    if (draw === 'fallback') marks = draft as number[];
    else if (army?.fallback && draw === 'none') marks = [...army.fallback];
    if (draw === 'sector') marks = (draft as string[]).map((s) => land.provincesOfState[s]?.[0] ?? 0).filter((p) => p > 0);
  }
  // Landings being prepared, as arrows from where the troops wait to where they will land.
  // A voyage to a port of the country's own side attacks nobody, so its arrow has a colour of its own.
  for (const voyage of [false, true]) {
    const landingsTo = new Map<number, number[]>();
    for (const l of game.state.landings ?? []) {
      const u = game.state.units[l.unit];
      if (!u || u.owner !== player || (l.by === 'ship') !== voyage) continue;
      const from = landingsTo.get(l.target) ?? [];
      if (!from.includes(u.province)) from.push(u.province);
      landingsTo.set(l.target, from);
    }
    for (const [to, from] of landingsTo) mapPlans.push({ pairs: [], line: [], from, to, selected: false, executing: !voyage, voyage });
  }
  const unitArmy = unit ? armyOfUnits(game.state).get(unit.id) : undefined;
  const moves = started && movesFor === player ? firstMoves(game.state, RULES, RESEARCH_RULES, player, visited) : [];
  const remind = game.state.hour < (game.state.startHour ?? 0) + FIRST_MOVES_DAYS * 24 ? moves : [];
  const alerts = useFresh(() => (started && game.ready ? alertsFor(game.state, game.land, RULES, RESEARCH_RULES, player, supplyLines, remind) : []), [...nowKey, started, game.ready, language(), remind.map((m) => `${m.id}${m.done}`).join()]);
  // Once a game day: achievements, autosave.
  const today = Math.floor(game.state.hour / 24);
  // Calls to arms, faction offers, peace offers and treaty offers are cards too, and stop the clock the same way.
  const waitingEvents = (game.state.diplomacy?.peaceOffers ?? []).filter((o) => o.to === player).length + (game.state.diplomacy?.treatyOffers ?? []).filter((o) => o.to === player).length + (game.state.diplomacy?.guaranteeOffers ?? []).filter((o) => o.to === player).length + (game.state.events?.pending ?? []).filter((e) => e.country === player).length + (game.state.diplomacy?.offers ?? []).filter((o) => o.to === player).length;
  useEffect(() => {
    if (waitingEvents > 0 && settings.get().pauseOnEvent && !online) game.setSpeed(0);
  }, [waitingEvents]);
  // Pause when your country is pulled into a war, or when the first battle of a fight starts.
  const warsNow = game.state.wars.filter((w) => w.split('|').includes(player)).length;
  const fightingNow = started && game.ready && Object.values(game.state.units).some((u) => u.owner === player && u.lastCombatHour >= 0 && u.lastCombatHour >= game.state.hour - 2);
  const prevWars = useRef(warsNow);
  const prevFighting = useRef(fightingNow);
  useEffect(() => {
    if (started && game.ready && !online && warsNow > prevWars.current && settings.get().pauseOnWar) { game.setSpeed(0); flash(t('war.pausedWar')); }
    prevWars.current = warsNow;
  }, [warsNow]);
  useEffect(() => {
    if (started && game.ready && !online && fightingNow && !prevFighting.current && settings.get().pauseOnBattle) { game.setSpeed(0); flash(t('war.pausedBattle')); }
    prevFighting.current = fightingNow;
  }, [fightingNow]);
  useEffect(() => {
    if (!started || game.watching || !game.state.countries[player]) return;
    for (const id of checkAchievements(game.state, player, game.land, { workshops: startWorkshops.current })) {
      sound.play('confirm');
      flash(wt('achievements.unlocked', { name: wt(`achievement.${id}`) }));
    }
  }, [today, started]);
  // Autosaves go by the days since the last one, not by the calendar: at high speed one redraw can pass several days.
  const autosaved = useRef<AutosaveMark | null>(null);
  useEffect(() => {
    // An ironman game saves itself at least once a month, whatever the setting.
    const every = game.ironman ? Math.min(settings.get().autosaveDays || 30, 30) : settings.get().autosaveDays;
    const next = autosaveStep(autosaved.current, game.gameNo, today, every, started && !game.watching && game.speed > 0);
    autosaved.current = next.mark;
    if (next.due) void game.save('auto');
  }, [today, started, game.gameNo]);
  // Each game put on the screen (new, continued, loaded, or a country picked) opens looking at the player's
  // capital. Only the map moves: nothing is selected and no panel opens.
  const lookedAt = useRef('');
  useEffect(() => {
    if (!started) { lookedAt.current = ''; return; }
    if (!loaded) return;
    const key = `${game.gameNo}|${player}`;
    const home = game.state.countries[player]?.capital ?? 0;
    if (lookedAt.current === key || home <= 0) return;
    lookedAt.current = key;
    setFocus((f) => ({ province: home, n: f.n + 1 }));
  }, [started, loaded, game.gameNo, player]);
  // The map's hover cards, box select and weather marks.
  const battleSet = new Set(battles.map((b) => b.province));
  const tipFor = (target: MapHover) => (!loaded || !started ? '' : mapTip(target, {
    state: game.state, land: game.land, world: loaded.world, player, intel: INTEL_RULES, supply: supplyLines,
    inContact: (p) => contact.has(p), level: (c, field) => intelOn(c)?.levels[field] ?? 0, blurred, ownSeas, battles: battleSet, build: screen === 'construction' ? buildTool : '',
  }));
  const onBox = (provinces: number[], add: boolean) => {
    const inside = new Set(provinces);
    const mine = sortedIds(game.state.units).filter((id) => game.state.units[id]!.owner === player && inside.has(game.state.units[id]!.province));
    const next = add ? [...new Set([...picked, ...mine])] : mine;
    setPicked(next);
    setUnitId(next[0] ?? '');
    setFleetId('');
    setSelected(0);
    sound.play(next.length > 0 ? 'select' : 'error');
    flash(next.length > 0 ? t('select.count', { n: next.length }) : wt('select.emptyBox'));
  };
  const skies = loaded && game.land?.terrainRules.weather ? loaded.world.states.map((s) => { const sky = skyOf(game.state, game.land, s.id); return sky === 'clear' ? '' : sky; }) : [];
  const onMapFailed = (error: unknown) => bootFail(error instanceof MissingFile ? 'file' : error instanceof NoWebGL ? 'webgl' : 'map', error instanceof Error ? error.message : String(error));
  const onLoaded = (data: LoadedWorld) => {
    setLoaded(data);
    game.setWorld(data.world);
  };

  // The music follows the game: the menu theme before it starts, the end piece at a peace conference
  // or when the game is decided, war while the player fights, tension while the world is alarmed, else peace.
  const mood: MusicMood = !started ? 'menu'
    : seat || (game.state.outcome && game.state.outcome.hour !== outcomeSeen) ? 'end'
    : game.state.countries[player] && atWarAtAll(game.state, player) ? 'war' : (game.state.diplomacy?.alarmMilli ?? 0) >= 500 ? 'tension' : 'peace';
  useEffect(() => sound.setMood(mood), [mood]);

  /** Shows a province: selects it and centres the map on it. */
  const showPlace = (province: number) => {
    if (province <= 0) return;
    setSelected(province);
    setFocus((f) => ({ province, n: f.n + 1 }));
  };
  const onSearch = (hit: SearchHit) => {
    if (hit.kind === 'city') showPlace(hit.province ?? 0);
    else if (hit.kind === 'country') showPlace(game.state.countries[hit.id]?.capital || (hit.province ?? 0));
    else if (hit.kind === 'state') showPlace(hit.province ?? 0);
    else if (hit.kind === 'army') { setArmyId(hit.id); setDraw('none'); setScreen('armies'); }
    else if (hit.kind === 'tech') setScreen('research');
    else if (hit.kind === 'topic') openWiki(hit.id);
  };

  /** Lets go of everything picked and drawn: another game, or another country, starts with a clean map. */
  const clearPicks = () => {
    setSelected(0); setUnitId(''); setPicked([]); setFleetId(''); setArmyId('');
    setDraw('none'); setDraft([]); setBuildTool(''); setReplayAtStep(-1);
    groups.current = {};
    lastOrder.current = [];
  };
  useEffect(clearPicks, [player]);

  // What the staff set up on the first day says so on its own screen, for as long as the first moves are being ticked off.
  const setUpNote = remind.length > 0 && SET_UP.some((id) => id === screen);
  const head = <><ScreenHead screen={screen} onScreen={setScreen} />{setUpNote && <p className="hint set-up-note" data-testid="set-up-note">{t('briefing.setUp')}</p>}</>;
  /** A screen that needs most of the width (Research, the Agenda, the Ledger...) pushes the map cards aside. */
  const wide = WIDE_SCREENS[screen];

  return (
    <div className="app">
      <TopBar
        hour={game.state.hour}
        speed={game.speed}
        lagging={game.lagging}
        speeds={SPEED_HOURS_PER_SECOND.length - 1}
        resumeAt={lastSpeed.current}
        onSpeed={(n) => { if (started || online) game.setSpeed(replaying && !online ? 0 : n); }}
        playerName={game.state.countries[player] ? countryName(game.state, player) : playerCountry?.name ?? player}
        playerId={player}
        playerColour={colourOf(player)}
        onFlag={() => setScreen((now) => (now === 'politics' ? '' : 'politics'))}
        leader={game.ready && <LeaderChip state={game.state} player={player} onPress={() => setScreen((now) => (now === 'politics' ? '' : 'politics'))} />}
        resources={game.ready && <ResourceStrip state={game.state} player={player} land={game.land} onScreen={setScreen} />}
        screens={game.ready && game.state.countries[player] && (
          <ScreenButtons open={screenShowing} onPress={(b) => pressScreen.current(b)} count={{
            research: <span className="skin-count" data-testid="research-count">{game.state.countries[player]?.research.active.length ?? 0}/{researchSlots(game.state, RESEARCH_RULES, player).total}</span>,
            decisions: waitingEvents > 0 ? <span className="badge">{waitingEvents}</span> : undefined,
          }} />
        )}
        alerts={<>
          <AlertRow alerts={alerts} onAlert={onAlert} />
          {/* Trouble with a multiplayer game shows whatever screen is open: without it the clock just seems stuck. */}
          {game.net?.started && (game.net.status === 'reconnecting' || game.net.status === 'closed' || (game.net.waitingFor.length > 0 && game.net.speed > 0)) && (
            <button className="running pause-chip" data-testid="net-chip" title={game.net.status === 'reconnecting' ? t('mp.reconnecting') : ''} onClick={() => setScreen('mp')}>
              {game.net.status === 'reconnecting' ? t('mp.chipLost') : game.net.status === 'closed' ? t('mp.closed') : t('mp.chipWaiting', { who: game.net.waitingFor.map((id) => game.net!.playerName(id)).join(', ') })}
            </button>
          )}
          {game.net?.started && game.net.speed === 0 && game.net.pause && (
            <button className="running pause-chip" data-testid="pause-chip" title={whyTip(game.net.pause.votes.includes(game.net.you) && wt('why.voted'), st('pause.why'))} disabled={game.net.pause.votes.includes(game.net.you)} onClick={() => game.net!.setSpeed(lastSpeed.current)}>
              {game.net.pause.by > 0 ? st('pause.by', { name: game.net.playerName(game.net.pause.by) }) : st('pause.nobody')} {st('pause.votes', { n: game.net.pause.votes.length, needed: game.net.pause.needed })}
              {game.net.pause.votes.includes(game.net.you) ? '' : ` · ${st('pause.vote')}`}
            </button>
          )}
          {game.running && <div className="running" role="status">{t('app.running', { days: Math.ceil(game.running.left / 24) })}</div>}
        </>}
        alarm={game.state.diplomacy && (
          <div className="alarm clickable" data-testid="alarm" role="button" tabIndex={0} onClick={() => setAlarmOpen(true)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setAlarmOpen(true); } }} title={t('alarm.why', { n: (game.state.diplomacy.alarmMilli / 10).toFixed(1) })}>
            <span className="alarm-bar"><span style={{ width: `${game.state.diplomacy.alarmMilli / 10}%` }} /></span>
            {/* With a picture skin, Alarm is a dial: the needle sweeps from calm to war as it rises. */}
            <span className="alarm-dial" aria-hidden="true"><span className="alarm-needle" style={{ transform: `rotate(${-120 + (game.state.diplomacy.alarmMilli / 1000) * 240}deg)` }} /></span>
            <span className="alarm-label">{t('alarm.label', { n: (game.state.diplomacy.alarmMilli / 10).toFixed(0) })}</span>
          </div>
        )}
        utilities={<>
          <button className={screen === 'ledger' ? 'active' : ''} title={t('ledger.openWhy', { key: keyLabel(settings.get().keys.ledger) })} data-testid="ledger-open" onClick={() => toggleScreen('ledger')}><IconLabel icon="ledger">{t('ledger.open')}</IconLabel></button>
          <button className={screen === 'charts' ? 'active' : ''} title={t('app.chartsHint', { key: keyLabel(settings.get().keys.charts) })} onClick={() => toggleScreen('charts')} data-testid="open-charts"><IconLabel icon="charts">{t('app.charts')}</IconLabel></button>
          <button className={outlinerOpen ? 'active' : ''} title={t('outliner.toggleWhy', { key: keyLabel(settings.get().keys.outliner) })} data-testid="outliner-open" aria-pressed={outlinerOpen} onClick={() => setOutlinerOpen((o) => !o)}><IconLabel icon="outliner">{t('outliner.toggle')}</IconLabel></button>
          <button className={screen === 'wiki' ? 'active' : ''} title={t('wiki.openWhy', { key: keyLabel(settings.get().keys.wiki) })} data-testid="wiki-open" onClick={() => { setWikiPage('basics'); toggleScreen('wiki'); }}><IconLabel icon="help">{t('wiki.open')}</IconLabel></button>
          <button className={mpOpen ? 'active' : ''} title={t('app.multiplayer')} onClick={() => setScreen(mpOpen ? '' : 'mp')} data-testid="mp-open">
            <IconLabel icon="multiplayer" keep={game.net?.room ? <span className="skin-count">({game.net.room})</span> : undefined}>{t('app.multiplayer')}</IconLabel>
          </button>
          <SoundMenu />
          <button data-testid="settings-open" title={wt('settings.open')} onClick={() => setSettingsOpen(true)}><IconLabel icon="settings">{wt('settings.open')}</IconLabel></button>
          <GameMenu>
            {(close) => (<>
              <div className="menu-list">
                <button data-testid="menu-save" onClick={() => { close(); void game.save('quick').then((ok) => { sound.play(ok ? 'confirm' : 'error'); flash(ok ? t('app.saved') : t('saves.failed')); }); }}>{wt('hud.menu.save', { key: keyLabel(settings.get().keys.save) })}</button>
                <button data-testid="menu-load" disabled={online} title={online ? t('app.notInMultiplayer') : ''} onClick={() => { close(); setSavesOpen(true); }}>{wt('hud.menu.saves')}</button>
                <button data-testid="menu-new" disabled={online} title={online ? t('app.notInMultiplayer') : t('app.mainMenuWhy')} onClick={() => { close(); askConfirm(t('confirm.new'), () => { void (game.ironman ? game.save() : Promise.resolve(true)).then(() => { game.restart(); clearPicks(); setStarted(false); setScreen(''); setReplayAtStep(-1); setConsoleOpen(false); sound.play('confirm'); flash(t('app.restarted')); }); }); }}>{t('app.mainMenu')}</button>
                <button data-testid="menu-rules" title={st('rules.openWhy')} onClick={() => { close(); setRulesOpen(true); }}>{st('rules.open')}</button>
                <button data-testid="menu-replay" title={st('replay.openWhy')} onClick={() => { close(); openReplay(); }}>{st('replay.open')}</button>
                <button onClick={() => { close(); setSettingsOpen(true); }}>{wt('settings.open')}</button>
                {settings.get().devTools && <button data-testid="open-console" title={t('app.consoleHint')} onClick={() => { close(); setConsoleOpen((o) => !o); }}>{t('app.console')}</button>}
              </div>
              {game.ready && game.state.countries[player] && (<>
                <label className="play-as">
                  {t('economy.playAs')}
                  <select disabled={game.ironman} title={game.ironman ? st('rules.ironmanWhy') : ''} value={player} onChange={(e) => setPlayer(e.target.value)} data-testid="player">
                    <CountryOptions state={game.state} agendaTrees={RULES.agendas?.countries ?? {}} also={player} />
                  </select>
                </label>
                {!online && (
                  <label className="play-as" title={t('economy.watchWhy')}>
                    {t('economy.watch')}
                    <input type="checkbox" disabled={game.ironman} title={game.ironman ? st('rules.ironmanWhy') : ''} checked={game.watching} onChange={(e) => game.setWatching(e.target.checked)} data-testid="watch" />
                  </label>
                )}
              </>)}
              {settings.get().devTools && <details className="debug" onToggle={(e) => setDebugOpen(e.currentTarget.open)}>
                <summary>{t('debug.title')}</summary>
                <table>
                  <thead>
                    <tr>
                      <th>{t('debug.country')}</th>
                      <th className="num">{t('debug.mandate')}</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {byCountryName(game.state, [...livingCountries(game.state)].filter((id) => game.state.countries[id])).map((id) => {
                      const c = game.state.countries[id]!;
                      return (
                        <tr key={id}>
                          <td>{countryName(game.state, id)}</td>
                          <td className="num">{(c.mandateMilli / MILLI).toFixed(1)}</td>
                          <td>
                            <button
                              disabled={c.mandateMilli < 10 * MILLI}
                              title={c.mandateMilli < 10 * MILLI ? wt('why.mandate') : ''}
                              onClick={() =>
                                game.issue({ type: 'country.spendMandate', country: id, amountMilli: 10 * MILLI, reason: t('debug.spendReason') })
                              }
                            >
                              {t('debug.spend')}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                <p className="fingerprint">
                  {t('debug.fingerprint')}: <code data-testid="fingerprint">{debugOpen ? game.fingerprint() : ''}</code>
                </p>
              </details>}
            </>)}
          </GameMenu>
          <input ref={fileInput} type="file" accept=".json,application/json" hidden onChange={(e) => {
            const picked = e.target.files?.[0];
            e.target.value = '';
            if (!picked) return;
            picked.text().then((text) => {
              const who = game.importSave(text);
              if (who !== null) clearPicks();
              if (who) setLocalPlayer(who);
              if (who !== null) { resumeSpeed.current = 0; setSavesOpen(false); }
              sound.play(who === null ? 'error' : 'confirm');
              flash(who === null ? game.lastLoadProblem() : game.lastLoadNote() || t('app.loaded'));
            });
          }} />
        </>}
      />

      {game.state.outcome && game.state.outcome.hour !== outcomeSeen && (
        <div className="outcome panel" data-testid="outcome">
          {(() => {
            const o = game.state.outcome!;
            const url = brief3Url(o.kind === 'domination' ? (o.country === player ? 'end-victory' : 'end-defeat') : 'end-the-long-game-ends-in-2100');
            return url ? <img className="outcome-picture" src={url} alt="" /> : null;
          })()}
          <h1>
            {game.state.outcome.kind === 'domination'
              ? t('outcome.domination', { name: countryName(game.state, game.state.outcome.country) })
              : t('outcome.date', { year: dateFromHour(game.state.outcome.hour).year, name: countryName(game.state, game.state.outcome.country) })}
          </h1>
          {game.state.outcome.country === player && <p>{t('outcome.youWon')}</p>}
          <button onClick={() => setOutcomeSeen(game.state.outcome!.hour)}>{t('outcome.continue')}</button>
          <button data-testid="outcome-replay" onClick={() => { setOutcomeSeen(game.state.outcome!.hour); openReplay(); }}>{st('replay.outcome')}</button>
        </div>
      )}
      {game.ready && game.land && game.state.countries[player] && Object.keys(game.state.states).length > 0 && !isAlive(game.state, player) && (
        <div className="fallen panel" data-testid="fallen">{t('outcome.fallen', { name: countryName(game.state, player) })}{!peaceCard && started && <> <button onClick={() => setPeaceCard({ kind: 'gone', winner: '' })}>{pt('card.pick')}</button></>}</div>
      )}
      {peaceCard && started && game.state.countries[player] && (
        <PeaceCard key={player} news={peaceCard} state={game.state} player={player} stateName={stateName} agendaTrees={RULES.agendas?.countries ?? {}} online={online} ironman={game.ironman}
          onClose={() => setPeaceCard(null)}
          onPick={(id) => { setPeaceCard(null); setPlayer(id); setScreen(''); setUnitId(''); setPicked([]); setFleetId(''); setArmyId(''); showPlace(game.state.countries[id]?.capital ?? 0); }}
          onLoad={() => { setPeaceCard(null); setSavesOpen(true); }}
          onNew={() => askConfirm(t('confirm.new'), () => { void (game.ironman ? game.save() : Promise.resolve(true)).then(() => { setPeaceCard(null); game.restart(); setStarted(false); setScreen(''); sound.play('confirm'); }); })}
          onTreaty={() => { setPeaceCard(null); setScreen('peace'); }}
        />
      )}
      {game.ready && !started && !online && !mpOpen && Object.keys(game.state.countries).length > 0 && (
        <StartScreen
          saved={game.savedPlayer()}
          difficulties={RULES.difficulty?.levels ?? { normal: {} }}
          computerLevels={RULES.difficulty?.computer ?? { normal: {} }}
          state={game.state}
          stateOf1939={game.start1939}
          agendaTrees={RULES.agendas?.countries ?? {}}
          colourOf={colourOf}
          onNew={(country, watch, year, setup) => {
            void game.restartFrom(year).then((ok) => {
              if (!ok) return flash(wt('start.1939Missing'));
              setLocalPlayer(country);
              clearPicks();
              game.setWatching(watch);
              // The rules first: an ironman game refuses nothing here, since none of these is a cheat.
              const standard = !setup.ironman && setup.agendas === 'historical' && setup.play === 'historical' && setup.endYear === optionsOf(game.state).endYear;
              // Free Agendas get fresh luck for the computer, so no two such games go the same way.
              if (!standard) game.issue({ type: 'game.setOptions', country, ironman: setup.ironman, agendas: setup.agendas, computer: setup.play, endYear: setup.endYear, ...(setup.agendas === 'free' || setup.play === 'free' ? { luck: Date.now() % 1_000_000_000 } : {}) });
              const { difficulty, computer } = setup;
              if (difficulty !== 'normal' && !watch) game.issue({ type: 'game.setDifficulty', country, level: difficulty });
              // The computer's strength goes to every great power it plays.
              const strong = RULES.difficulty?.computer?.[computer];
              if (strong && Object.keys(strong).length > 0) {
                for (const id of RULES.difficulty?.computerCountries ?? []) {
                  if (id !== country || watch) game.issue({ type: 'game.setDifficulty', country: id, level: computer, computer: true });
                }
              }
              if (!watch) game.prepareCountry(country);
              let workshops = 0;
              for (const id in game.state.states) if (game.state.states[id]!.owner === country) workshops += game.state.states[id]!.workshops;
              startWorkshops.current = workshops;
              setStarted(true);
              setVisited(new Set());
              setMovesFor(watch ? '' : country);
              if (!watch) setBriefingFor(country);
              sound.play('confirm');
            });
          }}
          onContinue={() => { void game.load().then((who) => { if (who === null) { sound.play('error'); return flash(game.lastLoadProblem() || t('app.noSave')); } clearPicks(); if (who) setLocalPlayer(who); setStarted(true); sound.play('confirm'); flash(game.lastLoadNote() || t('app.loaded')); }); }}
          onFile={(text) => { const who = game.importSave(text); if (who === null) return game.lastLoadProblem(); clearPicks(); if (who) setLocalPlayer(who); setStarted(true); flash(game.lastLoadNote() || t('app.loaded')); return ''; }}
          onMultiplayer={() => setScreen('mp')}
          onSettings={() => setSettingsOpen(true)}
        />
      )}
      <main className={`content${wide ? ' wide-open' : ''}`} style={wide ? ({ '--dock-w': wide } as CSSProperties) : undefined}>
        {alarmOpen && game.state.diplomacy && <AlarmHistory state={game.state} log={game.alarmLog} onClose={() => setAlarmOpen(false)} />}
        <EventsPanel state={game.state} land={game.land} player={player} issue={game.issue} decisionsOpen={decisionsOpen} onCloseDecisions={() => setDecisionsOpen(false)} stateName={stateName} />
        <MapCanvas countryNames={replaying ? Object.fromEntries(Object.keys(game.state.countries).map((id) => [id, countryName(game.state, id)])) : mapNames(game.state)} lights={replaying ? [] : lights} tipFor={tipFor} onBox={onBox} skies={replaying ? [] : skies} zoom={zoom} focus={focus} plans={replaying ? [] : mapPlans} marks={marks} mode={mapMode} selected={selected} onSelect={(id, add) => { if (id !== 0) sound.play('click'); pick(id, add); }} onDouble={pickSameKind} onLoaded={onLoaded} onFailed={onMapFailed} industry={industry} people={peopleColours} supply={supplyColours} units={replaying ? [] : mapUnits} route={replaying ? [] : route} onOrder={march} battles={replaying ? [] : battles.map((b) => b.province)} battleOdds={replaying ? [] : battleOdds} holding={replayMap ?? holding} bases={replaying ? [] : mapBases} fleets={replaying ? [] : [...atSea.values()]} seaRoute={seaRoute} seaBattles={replaying ? [] : seaBattles.map((b) => b.sea)} convoyRoutes={mode === 'supply' ? seaLines.map((l) => l.route) : []} />
        {replaying && <ReplayBar history={game.replay} at={replayAtStep} onAt={(n) => setReplayAtStep((now) => (n < 0 ? Math.min(now + 1, Math.max(0, replayLength(game.replay) - 1)) : n))} onClose={() => setReplayAtStep(-1)} />}

        {briefingFor && !screen && started && game.state.countries[briefingFor] && (
          <Briefing country={briefingFor} name={countryName(game.state, briefingFor)} year={dateFromHour(game.state.startHour ?? 0).year} moves={moves} onMove={(id) => { setDecisionsOpen(false); setScreen(id); }} onClose={() => setBriefingFor('')} onDismiss={() => { setBriefingFor(''); setMovesFor(''); }} onMore={() => { setBriefingFor(''); openWiki('basics'); }} />
        )}
        <div className="dock">
          {screen !== '' && (
            /* A new screen starts at its top: without the key the last one's scroll position carried over. */
            <div key={screen} className={`dock-screen${wide ? ' wide' : ''}`} data-testid="screen" data-screen={screen}>
              <ScreenBoundary name={screen} head={head}>
              {screen === 'mp' ? (
                <MultiplayerPanel head={head} net={game.net} state={game.state} connect={game.connect} disconnect={game.disconnect} startGame={game.startMultiplayer} startFrom={(year) => game.restartFrom(year).then((ok) => { if (!ok) flash(wt('start.1939Missing')); return ok; })} issue={game.issue} />
              ) : screen === 'wiki' ? (
                <Encyclopaedia key={wikiPage} page={wikiPage} head={head} />
              ) : !game.ready || !game.state.countries[player] ? null : screen === 'research' ? (
                <ResearchScreen state={game.state} player={player} rules={RESEARCH_RULES} pools={game.land?.rules.experiencePools} issue={game.issue} head={head} equipmentName={(id) => (`equipment.${id}` in EN_KEYS ? t(`equipment.${id}` as TextKey) : id)} flash={flash} />
              ) : screen === 'agenda' ? (
                RULES.agendas && <AgendaPanel state={game.state} book={RULES.agendas} player={player} issue={game.issue} stateName={stateName} head={head} onNotice={flash} />
              ) : screen === 'ledger' ? (
                <LedgerScreen state={game.state} land={game.land} player={player} intel={INTEL_RULES} intelOn={intelOn} head={head} onPick={(id) => showPlace(game.state.countries[id]?.capital ?? 0)} />
              ) : screen === 'charts' ? (
                <ChartsScreen state={game.state} stats={game.stats} player={player} intel={INTEL_RULES} intelOn={intelOn} head={head} />
              ) : screen === 'supply' ? (
                game.land && supplyLines && <SupplyScreen state={game.state} land={game.land} player={player} lines={supplyLines} stateName={stateName} portName={baseName} issue={game.issue} flash={flash} head={head}
                  onState={(id) => showPlace(game.land!.provincesOfState[id]?.[0] ?? 0)} />
              ) : screen === 'war' ? (
                game.land && <WarRoomPanel head={head} state={game.state} land={game.land} rules={RULES} player={player} army={army} alerts={alerts} battles={game.battles} issue={game.issue} flash={flash} placeName={placeName} onSelect={setSelected} onPlanLanding={() => startDraw('landing')} />
              ) : (
            <EconomyPanel tab={screen as EconomyTab} head={head} state={game.state} player={player} stateName={stateName} issue={game.issue} land={game.land} baseName={baseName} seaName={seaName} fleetId={fleetId} onPickFleet={pickFleet} convoysInUse={seaLines.reduce((n, l) => n + l.convoys, 0)} airTarget={province?.state ?? ''} airfieldNames={game.airfieldNames} mapCountry={region?.owner ?? ''} selectedProvince={selected} placeName={placeName} diplomacyTarget={region?.owner ?? ''} buildTool={buildTool} onBuildTool={setBuildTool} colourOf={colourOf} flash={flash}
              armies={game.land && (
                <ArmiesPanel
                  picked={group.map((u) => u.id)}
                  state={game.state}
                  land={game.land}
                  player={player}
                  issue={game.issue}
                  flash={flash}
                  armyId={armyId}
                  pincerWith={pincerWith}
                  onPincerWith={setPincerWith}
                  onPickArmy={(id) => { setArmyId(id); setDraw('none'); }}
                  here={here}
                  unit={unit}
                  draw={draw}
                  draft={draft}
                  onDraw={startDraw}
                  onFinishDraw={finishDraw}
                  placeName={placeName}
                  portName={baseName}
                  onPickUnit={(id) => { const u = game.state.units[id]; if (!u) return; showPlace(u.province); setUnitId(id); setPicked([]); }}
                />
              )}
            />
              )}
              </ScreenBoundary>
            </div>
          )}
          <div className="dock-inspect">
          {game.land && (seaSelected > 0 || fleet) && (
            <NavyPanel
              state={game.state}
              land={game.land}
              player={player}
              sea={seaSelected}
              here={fleetsHere}
              fleet={fleet}
              seaName={seaName}
              baseName={baseName}
              onPick={pickFleet}
              onSail={sail}
              onHalt={() => fleet && game.issue({ type: 'fleet.sail', country: fleet.owner, fleet: fleet.id, path: [] })}
              battle={seaBattle}
              onOrder={(command) => {
                const result = game.issue(command);
                sound.play(result.ok ? 'order' : 'error');
                if (!result.ok) flash(result.reason);
                else if (command.type === 'fleet.merge') setFleetId(command.into);
              }}
            />
          )}
          {group.length > 1 && !(screen === 'armies' && army && group.length === army.units.length && group.every((u) => army.units.includes(u.id))) && (
            <PickedPanel
              state={game.state} land={game.land} player={player} group={group} unitId={unitId} placeName={placeName} battle={battle}
              issue={game.issue} flash={flash}
              onPick={(ids) => { setPicked(ids.length > 1 ? ids : []); setUnitId(ids[0] ?? ''); }}
              onPutIn={putInArmy}
              onRaised={(id) => { setArmyId(id); setDraw('none'); setScreen('armies'); }}
            />
          )}
          {group.length <= 1 && game.land && (unit || (selected > 0 && (here.length > 0 || foreignHere.length > 0 || battle))) && (
            <ArmyPanel
              portName={baseName}
              armyLabel={unitArmy ? armyName(unitArmy) : ''}
              supply={unit && game.land && supplyLines ? supplyLineOf(supplyLines, game.land, unit) : undefined}
              state={game.state}
              land={game.land}
              player={player}
              here={here}
              foreign={foreignHere}
              unit={unit}
              selectedProvince={selected}
              placeName={placeName}
              onPick={(id) => { sound.play('select'); setUnitId(id === unitId ? '' : id); setPicked([]); setFleetId(''); }}
              onMarch={march}
              byTrain={byTrain}
              onByTrain={() => { sound.play('select'); setByTrain((b) => !b); }}
              onStop={() => unit && game.issue({ type: 'unit.stop', country: unit.owner, unit: unit.id })}
              onLand={(by) => {
                if (!unit) return;
                const result = by === 'ship'
                  ? game.issue({ type: 'unit.sail', country: unit.owner, unit: unit.id, to: selected })
                  : game.issue({ type: 'unit.land', country: unit.owner, unit: unit.id, target: selected, by });
                flash(result.ok ? t(by === 'ship' ? 'landing.sailed' : 'landing.ordered') : result.reason);
              }}
              onCancelLanding={() => unit && game.issue({ type: 'unit.cancelLanding', country: unit.owner, unit: unit.id })}
              onDesign={(template) => { if (unit) { const r = game.issue({ type: 'unit.setTemplate', country: unit.owner, unit: unit.id, template }); if (!r.ok) flash(r.reason); } }}
              battle={battle}
            />
          )}
          {province && state && !(screen === 'diplomacy' && region && region.owner !== player) && (
            <section className="panel state-card" data-testid="province-panel">
                <div className="swatch" style={{ background: `rgb(${colourOf(ownerId)?.join(',')})` }} />
                <div className="screen-head">
                  <h1>{state.name}</h1>
                  <CloseButton onClose={() => setSelected(0)} />
                </div>
                <p className="sub">{wt('hud.stateSub', { country: countryName(game.state, ownerId), terrain: t(`terrain.${province.terrain}`) })}</p>
                {occupier && occupier.id !== ownerId && <p className="sub">{t('province.occupied')}: {countryName(game.state, occupier.id)}</p>}
                {region && (
                  <div className="chips">
                    {([['workshop', region.workshops, t('state.workshops')], ['arsenal', region.arsenals, t('state.arsenals')], ['shipyard', region.shipyards ?? 0, t('state.shipyards')],
                      ['infrastructure', t('state.infrastructureValue', { n: region.infrastructure, max: RULES.buildings.infrastructure.maxLevel }), t('state.infrastructure')],
                      ['fort', region.forts ?? 0, t('state.forts')], ['antiAir', region.antiAir ?? 0, t('state.antiAir')]] as [string, string | number, string][]).map(([id, value, label]) => (
                      <span key={id} className="chip" title={label}><ArtIcon id={id} />{value}</span>
                    ))}
                    <span className="chip" title={t('state.slotsWhy', { own: region.slots, research: stateSlots(game.state, region.id) - region.slots })}>{t('state.slotsValue', { used: stateSlots(game.state, region.id) - freeSlots(game.state, region.id), slots: stateSlots(game.state, region.id) })}</span>
                  </div>
                )}
                <details className="more">
                  <summary>{wt('hud.details')}</summary>
                <dl>
                  <dt>{t('state.owner')}</dt>
                  <dd data-testid="province-country">{countryName(game.state, ownerId)}</dd>
                  <dt>{t('province.state')}</dt>
                  <dd>{state.name} <span className="muted">({state.id})</span></dd>
                  <dt>{t('province.stateSize')}</dt>
                  <dd>{t('province.stateProvinces', { n: state.provinces.length })}</dd>
                  <dt>{t('province.terrain')}</dt>
                  <dd data-testid="province-terrain">{t(`terrain.${province.terrain}`)}</dd>
                  {game.land?.terrainRules.weather && (() => {
                    const sky = weatherOf(game.state, game.land!, province.id);
                    const effect = sky === 'clear' ? undefined : game.land!.terrainRules.weather!.effects[sky];
                    return (
                      <div style={{ display: 'contents', cursor: 'help' }} title={effect ? t('province.weatherWhy', { slower: effect.movementCostMilli / 10, attack: -effect.attackMilli / 10 }) : t('province.weatherClearWhy')}>
                        <dt>{t('province.weather')}</dt>
                        <dd data-testid="province-weather">{t(`weather.${sky}`)}</dd>
                      </div>
                    );
                  })()}
                  <dt>{t('province.coast')}</dt>
                  <dd>{province.coastal ? t('province.coastal') : t('province.inland')}</dd>
                  <dt>{t('province.neighbours')}</dt>
                  <dd>{t('province.neighbourCount', { n: province.neighbours.length })}</dd>
                  {region && owner && (
                    <>
                      {occupier && (
                        <>
                          <dt>{t('province.occupied')}</dt>
                          <dd data-testid="province-occupier">{countryName(game.state, occupier.id)}</dd>
                        </>
                      )}
                      {game.state.occupation[region.id] && (
                        <>
                          <dt>{t('province.occupation')}</dt>
                          <dd>{t('peace.occupation', { compliance: Math.round(game.state.occupation[region.id]!.complianceMilli / 10), resistance: Math.round(game.state.occupation[region.id]!.resistanceMilli / 10), yield: Math.round(game.state.occupation[region.id]!.yieldMilli / 10) })}</dd>
                        </>
                      )}
                      <StatePeople region={region} />
                      <dt>{t('state.workshops')}</dt>
                      <dd data-testid="state-workshops">{region.workshops}</dd>
                      <dt>{t('state.arsenals')}</dt>
                      <dd data-testid="state-arsenals">{region.arsenals}</dd>
                      <dt>{t('state.slots')}</dt>
                      <dd title={t('state.slotsWhy', { own: region.slots, research: stateSlots(game.state, region.id) - region.slots })}>{t('state.slotsValue', { used: stateSlots(game.state, region.id) - freeSlots(game.state, region.id), slots: stateSlots(game.state, region.id) })}</dd>
                      <dt>{t('state.infrastructure')}</dt>
                      <dd>{t('state.infrastructureValue', { n: region.infrastructure, max: RULES.buildings.infrastructure.maxLevel })}</dd>
                      <dt>{t('state.shipyards')}</dt>
                      <dd>{region.shipyards ?? 0}</dd>
                      <dt>{t('state.forts')}</dt>
                      <dd data-testid="state-forts">{t('state.infrastructureValue', { n: region.forts ?? 0, max: RULES.buildings.fort.maxLevel })}</dd>
                      <dt>{t('state.antiAir')}</dt>
                      <dd>{t('state.infrastructureValue', { n: region.antiAir ?? 0, max: RULES.buildings.antiAir.maxLevel })}</dd>
                      {region.bombedMilli ? (
                        <>
                          <dt>{t('state.bombed')}</dt>
                          <dd data-testid="state-bombed" title={t('state.bombedWhy', { workshops: afterBombing(region.workshops, region.bombedMilli), allWorkshops: region.workshops, arsenals: afterBombing(region.arsenals, region.bombedMilli), allArsenals: region.arsenals, repair: (game.land?.air?.bombing?.repairDailyMilli ?? 0) / 10 })}>
                            {t('state.bombedValue', { n: region.bombedMilli / 10 })}
                          </dd>
                        </>
                      ) : null}
                      <dt>{t('state.coastalForts')}</dt>
                      <dd>{t('state.infrastructureValue', { n: region.coastalForts ?? 0, max: RULES.buildings.coastalFort.maxLevel })}</dd>
                      <dt>{t('state.radar')}</dt>
                      <dd>{t('state.infrastructureValue', { n: region.radar ?? 0, max: RULES.buildings.radar.maxLevel })}</dd>
                      <dt>{t('state.refineries')}</dt>
                      <dd data-testid="state-refineries">{t('state.infrastructureValue', { n: region.refineries ?? 0, max: RULES.buildings.refinery.maxLevel })}</dd>
                    </>
                  )}
                </dl>
                <TerrainEffects rules={TERRAIN_RULES} province={province} />
                </details>
                {region && buildBlock(game.state, game.land, player, region.id) && game.state.countries[player] && (
                  <p className="muted" data-testid="build-blocked">{region.owner !== player ? t('build.notYours') : plainReason(buildBlock(game.state, game.land, player, region.id))}</p>
                )}
                {region && !buildBlock(game.state, game.land, player, region.id) && (
                  <div className="build">
                    {(['workshop', 'arsenal', 'shipyard', 'infrastructure', 'fort', 'antiAir', 'coastalFort', 'radar', 'refinery'] as const).map((building) => {
                      const check = canBuild(building);
                      const why =
                        building === 'fort'
                          ? t('build.fortWhy', { n: (game.land?.rules.combat.fortDefencePerLevelMilli ?? 0) / 10, level: region.forts ?? 0, max: RULES.buildings.fort.maxLevel })
                          : building === 'antiAir'
                            ? t('build.antiAirWhy', { n: (game.land?.rules.combat.antiAirPerLevelMilli ?? 0) / 10, level: region.antiAir ?? 0, max: RULES.buildings.antiAir.maxLevel })
                            : building === 'coastalFort'
                              ? t('build.coastalFortWhy', { n: (game.land?.rules.landings?.orgLossPerFortMilli ?? 0) / 10, level: region.coastalForts ?? 0, max: RULES.buildings.coastalFort.maxLevel })
                              : building === 'radar'
                                ? t('build.radarWhy', { n: (game.land?.air?.combat.radarAttackPerLevelMilli ?? 0) / 10, m: (game.land?.air?.raids?.radarInterceptPerLevelMilli ?? 0) / 10, level: region.radar ?? 0, max: RULES.buildings.radar.maxLevel })
                                : building === 'refinery'
                                  ? t('build.refineryWhy', { n: RULES.buildings.refinery.yieldsYearly?.oil ?? 0, rubber: RULES.buildings.refinery.yieldsYearly?.rubber ?? 0, level: region.refineries ?? 0, max: RULES.buildings.refinery.maxLevel })
                                  : '';
                      return (
                        <button
                          key={building}
                          disabled={!check.ok}
                          title={check.ok ? why : region.owner !== player ? t('build.notYours') : `${check.reason}${why ? `\n${why}` : ''}`}
                          onClick={() => { const r = game.issue({ type: 'construction.add', country: player, state: region.id, building }); sound.play(r.ok ? 'build' : 'error'); }}
                        >
                          <ArtIcon id={building} />{t(`build.${building}`)}
                        </button>
                      );
                    })}
                    {CONVERSIONS.map((tool) => {
                      const check = checkOrder(game.state, toolOrder(tool, player, region.id), RULES, game.land);
                      const work = conversionWork(game.state, player, tool), days = conversionDays(game.state, player, tool, region.id);
                      return (
                        <button key={tool} disabled={!check.ok} data-testid={`convert-${tool}`}
                          title={whyTip(!check.ok && check.reason, conversionWhy(game.state, player, tool, region.id))}
                          onClick={() => { const r = game.issue(toolOrder(tool, player, region.id)); sound.play(r.ok ? 'build' : 'error'); }}>
                          <ArtIcon id={convertsTo(tool)!} />{t(days < 0 ? 'convert.buttonNoCrew' : 'convert.button', { name: toolName(tool), work, days })}
                        </button>
                      );
                    })}
                  </div>
                )}
                {region && owner && region.owner !== player && game.state.countries[player] && (
                  <div className="build" title={t('war.why')}>
                    {atWar(game.state, player, region.owner) ? (() => {
                      // Peace takes two: the overlord of a colony is asked, and answers for all of its empire.
                      const enemy = overlordOf(game.state, region.owner) || region.owner;
                      const name = countryName(game.state, enemy);
                      const offer = { type: 'relations.offerPeace' as const, country: player, target: enemy };
                      const peace = checkOrder(game.state, offer, RULES, game.land);
                      return (
                      <button data-testid="make-peace" disabled={!peace.ok} title={whyTip(!peace.ok && peace.reason, pt('offer.why'))} onClick={() => askConfirm(pt('offer.confirm', { name }), () => { const r = game.issue(offer); if (r.ok) { sound.play('confirm'); flash(pt('offer.sent', { name })); } }, pt('offer.yes'))}>
                        {pt('offer.button', { name })}
                      </button>
                      );
                    })() : (() => {
                      const check = checkOrder(game.state, { type: 'diplomacy.declareWar', country: player, target: region.owner }, RULES);
                      return (
                        <button className="danger" data-testid="declare-war" disabled={!check.ok} title={check.ok ? '' : check.reason} onClick={() => askConfirm(t('confirm.war', { name: countryName(game.state, owner.id) }), () => { const r = game.issue({ type: 'diplomacy.declareWar', country: player, target: region.owner }); flash(r.ok ? t('war.declared', { name: countryName(game.state, owner.id) }) : r.reason); })}>
                          {t('war.declare', { name: countryName(game.state, owner.id) })}
                        </button>
                      );
                    })()}
                    {RULES.politics?.lendLease && !atWar(game.state, player, region.owner) && game.state.wars.some((w) => w.split('|').includes(region.owner)) && (
                      <button
                        data-testid="lend-lease"
                        title={t('war.lendLeaseWhy', { share: RULES.politics.lendLease.shipmentShareMilli / 10, name: countryName(game.state, owner.id) })}
                        onClick={() => {
                          const store = game.state.countries[player]!.stockpile;
                          let sent = 0, why = '';
                          for (const equipment of Object.keys(store).sort()) {
                            const amount = Math.floor(((store[equipment] ?? 0) * RULES.politics!.lendLease!.shipmentShareMilli) / MILLI);
                            if (amount <= 0) continue;
                            const r = game.issue({ type: 'diplomacy.lendLease', country: player, target: region.owner, equipment, amount });
                            if (r.ok) sent += amount;
                            else why ||= r.reason;
                          }
                          flash(sent > 0 ? t('war.lendLeaseSent', { name: countryName(game.state, owner.id), n: sent }) : why || t('war.lendLeaseNothing'));
                        }}
                      >
                        {t('war.lendLease', { name: countryName(game.state, owner.id) })}
                      </button>
                    )}
                    {RULES.politics?.lendLease && !atWar(game.state, player, region.owner) && game.state.wars.some((w) => w.split('|').includes(region.owner)) && (
                      <button
                        data-testid="lend-lease-raw"
                        title={t('war.lendLeaseRawWhy', { share: RULES.politics.lendLease.shipmentShareMilli / 10, name: countryName(game.state, owner.id) })}
                        onClick={() => {
                          const store = game.state.countries[player]!.resourceStock;
                          let sent = 0, why = '';
                          for (const resource of Object.keys(RULES.resources).sort()) {
                            const amount = Math.floor(((store[resource] ?? 0) * RULES.politics!.lendLease!.shipmentShareMilli) / MILLI);
                            if (amount <= 0) continue;
                            const r = game.issue({ type: 'diplomacy.lendLease', country: player, target: region.owner, equipment: resource, amount });
                            if (r.ok) sent += amount;
                            else why ||= r.reason;
                          }
                          flash(sent > 0 ? t('war.lendLeaseRawSent', { name: countryName(game.state, owner.id), kt: (sent / 1000).toLocaleString(locale(), { maximumFractionDigits: 1 }) }) : why || t('war.lendLeaseNothing'));
                        }}
                      >
                        {t('war.lendLeaseRaw', { name: countryName(game.state, owner.id) })}
                      </button>
                    )}
                  </div>
                )}
            </section>
          )}
          </div>
        </div>

        {outlinerOpen && game.ready && started && game.state.countries[player] && (
          <Outliner state={game.state} land={game.land} player={player} stateName={stateName} onPlace={showPlace}
            onArmy={(id) => { setArmyId(id); setDraw('none'); setScreen('armies'); }} onFleet={(id) => pickFleet(id)} />
        )}

        {game.ready && started && game.state.countries[player] && game.land?.rules.operations && (
          <ArmyBar state={game.state} player={player} armyId={armyId} picked={group.length > 0 ? group.length : unit && unit.owner === player ? 1 : 0}
            onArmy={(id, add) => {
              // Shift and a click on a card puts what is picked into that army, as dragging divisions onto an army does in the genre.
              const mine = group.length > 0 ? group.map((u) => u.id) : unit && unit.owner === player ? [unit.id] : [];
              if (add && mine.length > 0) return putInArmy(id, mine);
              // Pressed again while it is open: let go. After Escape has closed everything, the card opens it again.
              const same = id === armyId && (screen === 'armies' || group.length > 0 || unitId !== '');
              setArmyId(same ? '' : id);
              setDraw('none');
              setFleetId('');
              setSelected(0);
              if (same) { setPicked([]); setUnitId(''); return; }
              // A click picks the whole army: a right-click on the map then sends every formation of it there.
              const all = armyPick(game.state, id, player);
              setPicked(all.length > 1 ? all : []);
              setUnitId(all[0] ?? '');
              setScreen('armies');
              const first = game.state.units[all[0] ?? ''];
              if (first) showPlace(first.province);
            }}
            onNew={() => {
              // The loose card picks every formation outside an army, ready for "Form an army" or a march order.
              const loose = looseFormations(game.state, player);
              if (loose.length === 0) return setScreen('armies');
              setPicked(loose.length > 1 ? loose : []);
              setUnitId(loose[0]!);
              setArmyId('');
              setFleetId('');
              setSelected(0);
              flash(t('select.count', { n: loose.length }));
            }} />
        )}

        <div className="map-dock" ref={mapDock}>
          <Messages state={game.state} player={player} ready={game.ready} stateName={stateName} placeName={placeName} agendas={RULES.agendas} onPlace={showPlace} onState={(id) => showPlace(game.land?.provincesOfState[id]?.[0] ?? 0)} onScreen={setScreen} onGoto={(id) => showPlace(game.state.countries[id]?.capital ?? 0)} />
        {(mode === 'states' || mode === 'provinces') && (
          <div className="legend panel" data-testid="mode-legend">
            <div className="legend-row">
              {PATCHES.slice(0, 4).map((c, i) => <span key={i} className="legend-swatch" style={{ background: `rgb(${c.join(',')})` }} />)}
              {t(`legend.${mode}`)}
            </div>
            <div className="legend-row"><span className="legend-swatch" style={{ background: 'rgb(18, 16, 15)' }} />{t('legend.border')}</div>
          </div>
        )}

        {mode === 'terrain' && (
          <div className="legend panel">
            {TERRAINS.map((terrain) => (
              <div key={terrain} className="legend-row">
                <span className="legend-swatch" style={{ background: `rgb(${TERRAIN_COLOURS[terrain].join(',')})` }} />
                {t(`terrain.${terrain}`)}
              </div>
            ))}
          </div>
        )}

        {mode === 'ideology' && (
          <div className="legend panel">
            {Object.keys(IDEOLOGY_COLOURS).map((i) => (
              <div key={i} className="legend-row">
                <span className="legend-swatch" style={{ background: `rgb(${IDEOLOGY_COLOURS[i]!.join(',')})` }} />
                {ideologyName(i)}
              </div>
            ))}
          </div>
        )}

        {mode === 'diplomacy' && (
          <div className="legend panel">
            {(Object.keys(RELATION_COLOURS) as (keyof typeof RELATION_COLOURS)[]).map((k) => (
              <div key={k} className="legend-row">
                <span className="legend-swatch" style={{ background: `rgb(${RELATION_COLOURS[k].join(',')})` }} />
                {t(`legend.${k}`)}
              </div>
            ))}
          </div>
        )}

        {mode === 'industry' && (
          <div className="legend panel">
            {[0, 1, 5, 10, 15].map((n) => (
              <div key={n} className="legend-row">
                <span className="legend-swatch" style={{ background: `rgb(${industryColour(n).join(',')})` }} />
                {n === 0 ? t('industry.none') : n === 15 ? t('industry.many') : n}
              </div>
            ))}
          </div>
        )}

        {mode === 'people' && (
          <div className="legend panel">
            {[0, 1_000_000, 4_000_000, 8_000_000].map((n) => (
              <div key={n} className="legend-row">
                <span className="legend-swatch" style={{ background: `rgb(${peopleColour(n).join(',')})` }} />
                {n === 0 ? t('people.none') : n === 8_000_000 ? t('people.many') : t('people.millions', { n: n / 1_000_000 })}
              </div>
            ))}
          </div>
        )}

        {stateMode && (
          <div className="legend panel" data-testid="mode-legend">
            {stateMode.legend(modeContext, (key, values) => t(key as Parameters<typeof t>[0], values)).map((row) => (
              <div key={row.label} className="legend-row">
                <span className="legend-swatch" style={{ background: `rgb(${row.colour.join(',')})` }} />
                {row.label}
              </div>
            ))}
          </div>
        )}

        {mode === 'supply' && (
          <div className="legend panel">
            {(['full', 'short', 'starving'] as const).map((k) => (
              <div key={k} className="legend-row">
                <span className="legend-swatch" style={{ background: `rgb(${supplyPalette()[k].join(',')})` }} />
                {t(`supply.${k}`)}
              </div>
            ))}
            <div className="legend-row">{t('supply.routes')}</div>
            <div className="legend-row">
              <span className="legend-swatch" style={{ background: `rgb(${supplyColour(undefined, 0, 24).join(',')})` }} />
              {t('supply.room')}
            </div>
          </div>
        )}
          <MapTools modes={MODES} mode={mode} onMode={setMode} onZoom={(f) => zoom.current?.(f)}
            search={game.ready && game.state.countries[player] && <SearchBox state={game.state} land={game.land} player={player} research={RESEARCH_RULES} states={loaded?.world.states ?? []} onHit={onSearch} />} />
        </div>
      </main>
      <HoverCards />
      {draw !== 'none' && <div className="notice draw-hint" data-testid="draw-hint">{draw === 'landing' ? wt('landing.hint') : t(draw === 'sector' ? 'ops.drawSectorHint' : draw === 'line' ? 'ops.drawLineHint' : draw === 'fallback' ? 'ops.drawFallbackHint' : draw === 'pincer' ? 'ops.drawPincerHint' : 'ops.drawArrowHint')}</div>}
      {consoleOpen && (
        <Console
          context={{ state: game.state, land: game.land, rules: RULES, player, selectedProvince: selected > 0 ? selected : unit?.province ?? 0, stateNames: Object.fromEntries((loaded?.world.states ?? []).map((s) => [s.id, s.name])) }}
          allowed={game.cheatsAllowed}
          issue={game.issueQuietly}
          runFor={game.runFor}
          onTag={setPlayer}
          fingerprint={game.fingerprint}
          onClose={() => setConsoleOpen(false)}
        />
      )}
      {settingsOpen && <SettingsPanel onClose={() => setSettingsOpen(false)} onMods={() => { setSettingsOpen(false); setModsOpen(true); }} />}
      {rulesOpen && <GameRulesPanel state={game.state} player={player} onClose={() => setRulesOpen(false)} />}
      {modsOpen && <ModsPanel online={online} onClose={() => setModsOpen(false)} />}
      {savesOpen && (
        <SavesPanel
          onExport={() => {
            const link = document.createElement('a');
            link.href = URL.createObjectURL(new Blob([game.exportSave()], { type: 'application/json' }));
            link.download = `frontwar-${player}-${formatDate(dateFromHour(game.state.hour)).replace(/[^0-9A-Za-z]+/g, '-')}.json`;
            link.click();
            URL.revokeObjectURL(link.href);
            flash(t('app.fileSaved'));
          }}
          onImport={() => fileInput.current?.click()}
          names={Object.fromEntries(Object.keys(game.state.countries).map((id) => [id, countryName(game.state, id)]))}
          online={online}
          ironman={game.ironman}
          onSave={(name) => game.save('manual', name)}
          onOpen={(id) => askConfirm(t('confirm.load'), () => { void game.load(id).then((who) => { if (who === null) { sound.play('error'); flash(game.lastLoadProblem() || t('app.noSave')); return; } resumeSpeed.current = 0; clearPicks(); if (who) setLocalPlayer(who); setStarted(true); setSavesOpen(false); sound.play('confirm'); flash(game.lastLoadNote() || t('app.loaded')); }); })}
          onClose={() => setSavesOpen(false)}
        />
      )}
      {notice.text && <div className={`notice${notice.bad ? ' refused' : ''}`} role={notice.bad ? 'alert' : 'status'} data-testid="notice">{notice.text}</div>}
      {/* Last, and outside every panel, so they lie above all of them. */}
      {helpOpen && <KeyHelp onClose={() => setHelpOpen(false)} />}
      <ConfirmHost />
    </div>
  );
}
