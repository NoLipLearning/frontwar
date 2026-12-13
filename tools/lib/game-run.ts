// One computer-only game watched by every test instrument at once: the league's yardsticks, the
// month-by-month metrics, and the sanity alarms with the exact day each first rang. The other
// tools (league, metrics, balance) all play their games through here, alone or in parallel.
import { RULES } from '../../src/game/setup';
import { GameSession, HOURS_PER_DAY, checkInvariants, dateFromHour, loadGame, saveGame, sortedIds, type Alarm, type Command } from '../../src/sim';
import { playLeagueGame, type LeagueBook, type LeagueGame } from '../league';
import { MetricsRecorder, type MetricRow } from './metrics';
import { computerGame, readJson, type StartName, type World } from './world';

export interface WatchedGameParams {
  seed: number;
  /** The game runs to 1 January of 1936 + years, whichever start it has. */
  years: number;
  start?: StartName;
  /** Record the month-by-month metrics (a little slower). */
  metrics?: boolean;
  /** Only these countries in the metrics. */
  countries?: string[];
  /** When a sanity alarm rings, replay the month day by day to find the day it began (at most this many alarms; 0 = off). */
  pinpoint?: number;
  /** How the computer plays: historical (the default) or free. */
  mode?: 'historical' | 'free';
  /** Play without the Timeline layer's steering, to see what history comes by itself. */
  noAnchors?: boolean;
}

export interface PinnedAlarm {
  code: string;
  detail: string;
  /** The day the alarm first rang, as text, and the orders given that day by the countries it names. */
  day: string;
  orders: string[];
}

export interface WatchedGame {
  params: WatchedGameParams;
  league: LeagueGame;
  rows: MetricRow[];
  detail: MetricsRecorder['detail'];
  orders: MetricsRecorder['orders'];
  pinned: PinnedAlarm[];
  fingerprint: string;
  endDate: string;
}

const dayText = (hour: number) => {
  const d = dateFromHour(hour);
  return `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`;
};

const kindOf = (a: Alarm) => `${a.code}|${a.detail.replace(/-?\d[\d.,]*/g, '#')}`;

/**
 * Finds the day a sanity alarm first rings: loads the save from before it, plays on a day at a
 * time with the computer in charge, and checks after each day. Returns the day and what the
 * countries named in the alarm were ordered to do that day.
 */
export function pinpointAlarm(world: World, save: string, code: string, maxDays = 31): PinnedAlarm | null {
  const session = new GameSession(loadGame(save), RULES, world.land);
  session.aiCountries = sortedIds(session.state.countries);
  let today: { command: Command; ok: boolean }[] = [];
  session.onCommand = (command, ok) => today.push({ command, ok });
  for (let d = 0; d < maxDays; d++) {
    today = [];
    session.advance(HOURS_PER_DAY);
    const alarm = checkInvariants(session.state, RULES, world.land).find((a) => a.code === code);
    if (!alarm) continue;
    const named = sortedIds(session.state.countries).filter((id) => new RegExp(`\\b${id}\\b`).test(alarm.detail));
    const orders = today
      .filter((c) => named.length === 0 || named.includes((c.command as { country?: string }).country ?? ''))
      .slice(0, 25)
      .map((c) => `${c.ok ? '' : '(refused) '}${JSON.stringify(c.command)}`);
    return { code, detail: alarm.detail, day: dayText(session.state.hour - 1), orders };
  }
  return null;
}

export function playWatchedGame(world: World, params: WatchedGameParams, log: (line: string) => void = () => {}): WatchedGame {
  const book = readJson('data/ai/league.json') as LeagueBook;
  const session = computerGame(world, params.seed, params.start ?? '1936');
  if (params.noAnchors) delete RULES.anchors;
  if (params.mode === 'free') session.state.options = { computer: 'free' };
  const recorder = params.metrics ? new MetricsRecorder(session, world.land, params.seed, { countries: params.countries }) : null;
  const pinned: PinnedAlarm[] = [];
  const known = new Set<string>();
  let lastSave = params.pinpoint ? saveGame(session.state) : '';
  const league = playLeagueGame(book, world.scenario, world.land, params.seed, params.years, {
    begin: () => recorder?.start(),
    month: (s) => {
      recorder?.sample();
      if (!params.pinpoint) return;
      for (const alarm of checkInvariants(s.state, RULES, world.land)) {
        if (known.has(kindOf(alarm))) continue;
        known.add(kindOf(alarm));
        if (pinned.length >= params.pinpoint || pinned.some((p) => p.code === alarm.code)) continue;
        log(`sanity alarm ${alarm.code}: finding the day it began...`);
        // The recorder's ledger is put aside while the month is replayed, then handed back.
        recorder?.stop();
        const found = pinpointAlarm(world, lastSave, alarm.code);
        recorder?.start();
        pinned.push(found ?? { code: alarm.code, detail: alarm.detail, day: `in the month ending ${dayText(s.state.hour)}`, orders: [] });
      }
      lastSave = saveGame(s.state);
    },
    end: () => recorder?.stop(),
  }, session);
  return {
    params,
    league,
    rows: recorder?.rows ?? [],
    detail: recorder?.detail ?? {},
    orders: recorder?.orders ?? {},
    pinned,
    fingerprint: session.fingerprint(),
    endDate: dayText(session.state.hour),
  };
}
