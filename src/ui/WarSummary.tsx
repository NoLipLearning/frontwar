import { MILLI, formatDate, dateFromHour, surrenderTable, type BattleLog, type Conflict, type GameState, type LandData } from '../sim';
import { locale } from './lang/language';
import { wt } from './lang/war.en';
import { countryName } from './names';
import { useState } from 'react';
import { blocsOf } from './blocs';
import { pt } from './lang/peace.en';

const pct = (milli: number) => Math.round(milli / 10);

/** Battles in the log (the newest few dozen) that a country won and lost, as attacker or defender. */
function battleTally(battles: BattleLog, country: string): { won: number; lost: number } {
  let won = 0, lost = 0;
  for (const b of battles.records) {
    if (b.endHour < 0 || (b.attacker !== country && b.defender !== country)) continue;
    if ((b.holder === b.attacker) === (b.attacker === country)) won++;
    else lost++;
  }
  return { won, lost };
}

/** For each war: both sides side by side, member by member, from the state alone. */
export function WarSummary({ state, land, battles, player }: { state: GameState; land: LandData; battles: BattleLog; player: string }) {
  const [open, setOpen] = useState<string[]>([]);
  if (state.conflicts.length === 0) return null;
  const table = land.peace ? surrenderTable(state, land, land.peace) : undefined;
  const name = (id: string) => countryName(state, id);
  const today = Math.floor(state.hour / 24);
  const formations: Record<string, number> = {};
  for (const id in state.units) { const o = state.units[id]!.owner; formations[o] = (formations[o] ?? 0) + 1; }
  const n = (x: number) => x.toLocaleString(locale());
  const mine = state.conflicts.filter((c) => [...c.attackers, ...c.defenders].includes(player));
  const rest = state.conflicts.filter((c) => !mine.includes(c));
  const row = (c: Conflict, id: string, leader: string) => {
    const own = state.countries[id];
    const line = table?.get(id);
    const tally = battleTally(battles, id);
    return (
      <tr key={id} data-testid="war-member" className={id === player ? 'picked' : ''}>
        <td title={wt('warsum.joinedWhy', { name: name(id), day: formatDate(dateFromHour((c.joined[id] ?? c.sinceDay) * 24)), why: wt(`warsum.why.${c.why[id] ?? 'leader'}`) })}>{name(id)}{id === leader ? ` ${wt('warsum.leader')}` : ''}</td>
        <td className="num" title={wt('warsum.formationsWhy')}>{n(formations[id] ?? 0)}</td>
        <td className="num" title={wt('warsum.manpowerWhy')}>{n(own?.manpower ?? 0)}</td>
        <td className="num" title={wt('warsum.battlesWhy', { n: battles.records.length })}>{tally.won}–{tally.lost}</td>
        <td className={`num ${line && line.lostMilli > 0 ? 'bad' : ''}`} title={line ? wt('warsum.heldWhy', { worth: n(line.worth), held: n(Math.floor(line.lostMilli / MILLI)) }) : ''}>{line ? `${pct(line.worth === 0 ? MILLI : Math.floor((line.lostMilli * MILLI) / line.worth))}%` : '—'}</td>
        <td className={`num ${line && line.pressureMilli * 2 >= line.limitMilli ? 'bad' : ''}`} title={line ? wt('warsum.surrenderWhy', { pressure: pct(line.pressureMilli), limit: pct(line.limitMilli), capital: line.capitalLost ? wt('warsum.capitalLost') : '', support: line.warSupportMilli !== undefined ? wt('warsum.supportLine', { n: pct(line.warSupportMilli) }) : '' }) : ''}>
          {line ? <span className="meter"><i style={{ width: `${Math.min(100, line.limitMilli > 0 ? Math.floor((line.pressureMilli * 100) / line.limitMilli) : 100)}%` }} /><b>{Math.min(100, line.limitMilli > 0 ? Math.floor((line.pressureMilli * 100) / line.limitMilli) : 100)}%</b></span> : '—'}
        </td>
      </tr>
    );
  };
  /** One side's rows: subjects folded under their overlord until asked for. */
  const side = (c: Conflict, members: string[], leader: string) => blocsOf(state, members).flatMap(({ id, subjects }) => {
    const key = `${c.id}|${id}`, shown = open.includes(key);
    const armies = subjects.reduce((sum, s) => sum + (formations[s] ?? 0), 0);
    return [
      row(c, id, leader),
      ...(subjects.length === 0 ? [] : [
        <tr key={`${id}-subjects`} className="subject-row">
          <td><button className="link" aria-expanded={shown} title={pt(shown ? 'bloc.hide' : 'bloc.show', { name: name(id) })} data-testid="war-subjects" onClick={() => setOpen(shown ? open.filter((k) => k !== key) : [...open, key])}>{shown ? '▾' : '▸'} {pt('bloc.subjects', { n: subjects.length })}</button></td>
          <td className="num">{n(armies)}</td><td colSpan={4} />
        </tr>,
        ...(shown ? subjects.map((s) => row(c, s, leader)) : []),
      ]),
    ];
  });
  const war = (c: Conflict) => (
    <div key={c.id} className="war-summary" data-testid="war-summary">
      <h4>{wt('warsum.war', { a: name(c.attackerLeader), d: name(c.defenderLeader), days: Math.max(0, today - c.sinceDay) })}{c.limited ? ` ${wt('warsum.limited')}` : ''}</h4>
      <table className="resources">
        <thead>
          <tr>
            <th>{wt('warsum.country')}</th>
            <th className="num">{wt('warsum.formations')}</th>
            <th className="num">{wt('warsum.manpower')}</th>
            <th className="num" title={wt('warsum.battlesWhy', { n: battles.records.length })}>{wt('warsum.battles')}</th>
            <th className="num" title={wt('warsum.heldHead')}>{wt('warsum.held')}</th>
            <th title={wt('warsum.surrenderHead')}>{wt('warsum.surrender')}</th>
          </tr>
        </thead>
        <tbody>
          <tr className="side-row"><th colSpan={6}>{wt('warsum.attackers')}</th></tr>
          {side(c, c.attackers, c.attackerLeader)}
          <tr className="side-row"><th colSpan={6}>{wt('warsum.defenders')}</th></tr>
          {side(c, c.defenders, c.defenderLeader)}
        </tbody>
      </table>
    </div>
  );
  return (
    <div data-testid="war-summaries">
      <h3>{wt('warsum.title')}</h3>
      {mine.map(war)}
      {rest.length > 0 && (
        <details className="fold">
          <summary>{wt('warsum.others', { n: rest.length })}</summary>
          {rest.map(war)}
        </details>
      )}
    </div>
  );
}
