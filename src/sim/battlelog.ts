import { controllerOf, currentBattles, type LandData } from './land';
import type { CountryId, GameState } from './state';
import type { ProvinceId } from './world';

/**
 * The battle log: land battles as they begin and end, for the interface. Battles are not kept
 * in the game state (they are worked out fresh from where formations stand), so the log is kept
 * beside the state by `GameSession`, like the Charts history: it never changes the fingerprint
 * or the save. It holds the newest `BATTLE_LOG_CAP` battles only.
 */
export const BATTLE_LOG_CAP = 60;

export interface BattleRecord {
  province: ProvinceId;
  attacker: CountryId;
  defender: CountryId;
  startHour: number;
  /** The hour it was seen to be over, or -1 while it goes on. */
  endHour: number;
  /** The most formations seen on each side. */
  attackers: number;
  defenders: number;
  /** Who held the province when it ended: the attacker won if it is the attacker. '' while it goes on. */
  holder: CountryId;
}

export interface BattleLog {
  records: BattleRecord[];
}

export const newBattleLog = (): BattleLog => ({ records: [] });

/** Whether something read from a save is a battle log, whole and in shape. */
export function isBattleLog(value: unknown): value is BattleLog {
  const records = (value as Partial<BattleLog> | null)?.records;
  return Array.isArray(records) && records.length <= BATTLE_LOG_CAP && records.every((r) => !!r && typeof r.province === 'number' && typeof r.attacker === 'string' && typeof r.defender === 'string' && typeof r.startHour === 'number' && typeof r.endHour === 'number' && typeof r.attackers === 'number' && typeof r.defenders === 'number' && typeof r.holder === 'string');
}

/** Looks at the battles now and writes down those that have begun and ended since the last look. Once a game day is enough. */
export function recordBattles(log: BattleLog, state: GameState, land: LandData): void {
  const open = new Map<string, BattleRecord>();
  for (const r of log.records) if (r.endHour < 0) open.set(`${r.province}|${r.attacker}`, r);
  if (state.wars.length === 0 && open.size === 0) return;
  for (const battle of currentBattles(state, land)) {
    const first = state.units[battle.attackers.engaged[0] ?? battle.attackers.reserve[0] ?? ''];
    const other = state.units[battle.defenders.engaged[0] ?? battle.defenders.reserve[0] ?? ''];
    if (!first || !other) continue;
    const key = `${battle.province}|${first.owner}`;
    const attackers = battle.attackers.engaged.length + battle.attackers.reserve.length;
    const defenders = battle.defenders.engaged.length + battle.defenders.reserve.length;
    const known = open.get(key);
    if (known) {
      known.attackers = Math.max(known.attackers, attackers);
      known.defenders = Math.max(known.defenders, defenders);
      open.delete(key);
    } else {
      log.records.push({ province: battle.province, attacker: first.owner, defender: other.owner, startHour: state.hour, endHour: -1, attackers, defenders, holder: '' });
    }
  }
  // Whatever is still listed as open was not found this time: it is over.
  for (const record of open.values()) {
    record.endHour = state.hour;
    record.holder = controllerOf(state, land, record.province) ?? '';
  }
  if (log.records.length > BATTLE_LOG_CAP) {
    // Finished battles go first; battles under way are never dropped before finished ones.
    const over = log.records.length - BATTLE_LOG_CAP;
    let dropped = 0;
    log.records = log.records.filter((r) => !(r.endHour >= 0 && dropped < over && ++dropped));
    if (log.records.length > BATTLE_LOG_CAP) log.records.splice(0, log.records.length - BATTLE_LOG_CAP);
  }
}
