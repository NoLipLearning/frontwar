import { locale } from './lang/language';
import { useState } from 'react';
import { MILLI, dateFromHour, demandCost, formatDate, puppetsOf, sortedIds, standings, statesOf, surrenderTable, type Command, type CommandResult, type Conference, type Demand, type GameState, type LandData, type PeaceRecord } from '../sim';
import { t } from './lang/en';
import { PEACE_RULES } from './useGame';

interface Props {
  state: GameState;
  player: string;
  issue: (command: Command) => CommandResult;
  land: LandData | undefined;
  stateName: (id: string) => string;
}

const pct = (milli: number) => Math.round(milli / 10);
const pts = (milli: number) => (milli / MILLI).toLocaleString(locale(), { maximumFractionDigits: 1 });

/** Wars and how close each side is to surrender, peace conferences, occupation, puppets and the standings. */
export function PeacePanel({ state, player, issue, land, stateName }: Props) {
  if (!land) return null;
  const rules = PEACE_RULES;
  const name = (id: string) => state.countries[id]?.name ?? id;
  const table = surrenderTable(state, land, rules);
  const enemies = sortedIds(state.countries).filter((c) => state.wars.includes(c < player ? `${c}|${player}` : `${player}|${c}`));
  const bar = (country: string) => {
    const line = table.get(country);
    if (!line) return null;
    const why = t('peace.pressureWhy', {
      country: name(country),
      lost: pts(line.lostMilli),
      worth: line.worth,
      share: line.worth === 0 ? 100 : pct(Math.floor(line.lostMilli / line.worth)),
      capital: line.capitalLost ? t('peace.capitalLost', { percent: pct(rules.surrender.capitalLostMilli) }) : '',
      limit: pct(line.limitMilli),
      line: line.warSupportMilli !== undefined && rules.surrender.byWarSupport
        ? t('peace.lineWhy', { support: pct(line.warSupportMilli), low: pct(rules.surrender.byWarSupport.lineLowMilli), lowSupport: pct(rules.surrender.byWarSupport.supportLowMilli), high: pct(rules.surrender.byWarSupport.lineHighMilli), highSupport: pct(rules.surrender.byWarSupport.supportHighMilli), days: rules.surrender.minWarDays ?? 0 })
        : '',
      capitalWorth: rules.worth.capitalWeight,
    });
    const fill = Math.min(100, Math.round((line.pressureMilli * 100) / line.limitMilli));
    return (
      <div className="surrender" title={why} data-testid={`surrender-${country}`}>
        <span>{country === player ? t('peace.you') : name(country)}</span>
        <span className="surrender-bar"><span style={{ width: `${fill}%` }} /></span>
        <small className="muted">{t('peace.pressure', { percent: pct(line.pressureMilli) })}</small>
      </div>
    );
  };
  const conferences = state.conferences.filter((c) => c.seats.some((s) => s.country === player));
  const occupied = sortedIds(state.occupation).filter((id) => state.occupation[id]!.occupier === player);
  const lost = sortedIds(state.occupation).filter((id) => state.states[id]?.owner === player);
  const me = state.countries[player];
  const puppets = puppetsOf(state, player);
  const ranking = standings(state, land, rules).filter((s) => !state.countries[s.country]?.overlord).slice(0, 8);
  const occupationWhy = t('peace.occupationWhy', {
    base: pct(rules.occupation.yieldBaseMilli),
    max: pct(rules.occupation.yieldMaxMilli),
    grow: `${rules.occupation.resistanceDailyMilli / 10}%`,
    suppress: `${rules.occupation.suppressPerFormationMilli / 10}%`,
    calm: pct(rules.occupation.calmMilli),
    uprising: pct(rules.occupation.uprisingMilli),
  });
  const occupationLine = (id: string) => {
    const o = state.occupation[id]!;
    return t('peace.occupation', { compliance: pct(o.complianceMilli), resistance: pct(o.resistanceMilli), yield: pct(o.yieldMilli) });
  };
  return (
    <div data-testid="peace">
      <h2>{t('peace.wars')}</h2>
      {enemies.length === 0 && <p className="muted">{t('peace.noWars')}</p>}
      {enemies.map((enemy) => (
        <div key={enemy} className="war">
          <h3>{t('peace.versus', { name: name(enemy) })}</h3>
          {bar(player)}
          {bar(enemy)}
        </div>
      ))}
      {conferences.map((c) => (
        <ConferenceView key={c.loser} conference={c} state={state} land={land} player={player} issue={issue} stateName={stateName} />
      ))}
      {(occupied.length > 0 || lost.length > 0) && (
        <>
          {occupied.length > 0 && <h2>{t('peace.occupied')}</h2>}
          <ul className="queue" title={occupationWhy}>
            {occupied.map((id) => (
              <li key={id} className="queue-head"><span>{stateName(id)}</span><small className="muted">{occupationLine(id)}</small></li>
            ))}
          </ul>
          {lost.length > 0 && <h2>{t('peace.lost')}</h2>}
          <ul className="queue" title={occupationWhy}>
            {lost.map((id) => (
              <li key={id} className="queue-head"><span>{stateName(id)} <small className="muted">({name(state.occupation[id]!.occupier)})</small></span><small className="muted">{occupationLine(id)}</small></li>
            ))}
          </ul>
        </>
      )}
      {(me?.overlord || puppets.length > 0) && (
        <>
          <h2>{t('peace.puppets')}</h2>
          {me?.overlord && <p>{t('peace.overlord', { name: name(me.overlord) })}</p>}
          {puppets.length > 0 && <p>{t('peace.yourPuppets', { list: puppets.map(name).join(', ') })}</p>}
        </>
      )}
      {state.peaceLog.length > 0 && (
        <>
          <h2>{t('peace.log')}</h2>
          <ul className="log">
            {[...state.peaceLog].reverse().slice(0, 6).map((r) => (
              <li key={`${r.hour}-${r.loser}`}>
                {t('peace.logEntry', { date: formatDate(dateFromHour(r.hour)).replace(/^\d\d:00, /, ''), name: name(r.loser) })} {describe(r, name, stateName)}
              </li>
            ))}
          </ul>
        </>
      )}
      <h2 title={t('peace.standingsWhy', { domination: pct(rules.victory.dominationMilli), year: dateFromHour(state.endHour).year })}>{t('peace.standings')}</h2>
      <table className="ledger plain" data-testid="standings" title={t('peace.standingsWhy', { domination: pct(rules.victory.dominationMilli), year: dateFromHour(state.endHour).year })}>
        <tbody>
          {ranking.map((s) => (
            <tr key={s.country} className={s.country === player ? 'mine' : ''}>
              <th>{name(s.country)}</th>
              <td>{t('peace.share', { percent: (s.shareMilli / 10).toFixed(1) })}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** One line saying what a peace treaty decided. */
export function describe(record: PeaceRecord, name: (id: string) => string, stateName: (id: string) => string): string {
  if (record.results.length === 0) return t('peace.result.none');
  return record.results
    .map((r) => {
      const d = r.demand;
      if (d.kind === 'take') return t('peace.result.take', { winner: name(r.country), state: stateName(d.state) });
      if (d.kind === 'annex') return t('peace.result.annex', { winner: name(r.country), name: name(record.loser) });
      if (d.kind === 'puppet') return t('peace.result.puppet', { winner: name(r.country), name: name(record.loser) });
      return t('peace.result.liberate', { winner: name(r.country), target: name(d.country) });
    })
    .join('; ') + '.';
}

const same = (a: Demand, b: Demand) => JSON.stringify(a) === JSON.stringify(b);

function ConferenceView({ conference, state, land, player, issue, stateName }: { conference: Conference; state: GameState; land: LandData; player: string; issue: Props['issue']; stateName: Props['stateName'] }) {
  const rules = PEACE_RULES;
  const seat = conference.seats.find((s) => s.country === player)!;
  const [draft, setDraft] = useState<Demand[]>(seat.demands ?? []);
  const name = (id: string) => state.countries[id]?.name ?? id;
  const loser = conference.loser;
  const label = (d: Demand) =>
    d.kind === 'take' ? t('peace.take', { state: stateName(d.state) })
    : d.kind === 'annex' ? t('peace.annex', { name: name(loser) })
    : d.kind === 'puppet' ? t('peace.puppet', { name: name(loser) })
    : t('peace.liberate', { name: name(d.country) });
  const left = statesOf(state, loser);
  const cores = [...new Set(left.map((id) => state.states[id]!.core).filter((c) => c !== loser && c !== player))].sort();
  const offers: Demand[] = [{ kind: 'annex' }, { kind: 'puppet' }, ...cores.map((c) => ({ kind: 'liberate' as const, country: c })), ...left.map((id) => ({ kind: 'take' as const, state: id }))];
  const costWhy = t('peace.costWhy', { held: pct(rules.conference.heldDiscountMilli), puppet: pct(rules.conference.puppetCostMilli), liberate: pct(rules.conference.liberateCostMilli) });
  const why = t('peace.conferenceWhy', {
    points: pts(seat.pointsMilli),
    join: pct(rules.conference.joinShareMilli),
    held: pct(rules.conference.heldValueMilli),
    name: name(loser),
    deadline: formatDate(dateFromHour(conference.deadlineHour)),
  });
  const send = () => issue({ type: 'peace.submit', country: player, loser, demands: draft });
  return (
    <section className="conference" data-testid="conference">
      <h2 title={why}>{t('peace.conference', { name: name(loser) })}</h2>
      <p title={why}>{t('peace.points', { points: pts(seat.pointsMilli) })}</p>
      <p className="muted">{t('peace.seats', { list: conference.seats.map((s) => `${name(s.country)} (${pts(s.pointsMilli)})`).join(', ') })}</p>
      <h3>{t('peace.yourDemands')}</h3>
      {draft.length === 0 && <p className="muted">{t('peace.noDemands')}</p>}
      <ol className="demands">
        {draft.map((d, i) => (
          <li key={i}>
            {label(d)} <button onClick={() => setDraft(draft.filter((_, j) => j !== i))}>{t('peace.remove')}</button>
          </li>
        ))}
      </ol>
      <button className="primary" data-testid="peace-submit" onClick={send}>{t('peace.submit')}</button>
      {seat.demands !== null && <p className="muted">{t('peace.sent')} {conference.seats.some((s) => s.demands === null) ? t('peace.waiting') : ''}</p>}
      <h3 title={costWhy}>{t('peace.offer')}</h3>
      <ul className="queue offers" title={costWhy}>
        {offers.filter((d) => !draft.some((x) => same(x, d))).map((d) => {
          const cost = demandCost(state, land, rules, loser, player, d);
          const held = d.kind === 'take' && (land.provincesOfState[d.state] ?? []).every((p) => state.control[p] === player);
          return (
            <li key={JSON.stringify(d)} className="queue-head">
              <button disabled={cost < 0} data-testid="peace-offer" onClick={() => setDraft([...draft, d])}>{label(d)}</button>
              <small className="muted">{cost < 0 ? t('peace.cannot') : held ? t('peace.costHeld', { cost: pts(cost) }) : t('peace.cost', { cost: pts(cost) })}</small>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
