import { locale } from './lang/language';
import { useMemo, useState } from 'react';
import { MILLI, modifierOf, occupationReport, troopsByState, dateFromHour, demandBudget, demandCost, heldBy, overlordOf, planPeaceDemands, formatDate, puppetsOf, sortedIds, standings, statesOf, surrenderTable, type Command, type CommandResult, type Conference, type Demand, type GameState, type LandData, type PeaceRecord } from '../sim';
import { t, type TextKey } from './lang/en';
import { PEACE_RULES } from './useGame';
import { wt } from './lang/war.en';
import { countryName } from './names';
import { blocsOf } from './blocs';
import { pt } from './lang/peace.en';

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
  const name = (id: string) => countryName(state, id);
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
      conditions: modifierOf(state, country, 'surrenderLineMilli') !== 0 ? t('peace.lineConditions', { percent: pct(modifierOf(state, country, 'surrenderLineMilli')) }) : '',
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
  const lost = sortedIds(state.occupation).filter((id) => state.states[id]?.owner === player && state.occupation[id]!.occupier !== player);
  const me = state.countries[player];
  const puppets = puppetsOf(state, player);
  const ranking = standings(state, land, rules).filter((s) => !overlordOf(state, s.country)).slice(0, 8);
  const occ = rules.occupation;
  const occupationWhy = t('peace.occupationWhy', {
    base: pct(occ.yieldBaseMilli),
    max: pct(occ.yieldMaxMilli),
    up: `${occ.target.stepUpMilli / 10}%`,
    calm: pct(occ.calmMilli),
    sabotage: pct(occ.sabotage?.fromMilli ?? 1000),
    uprising: pct(occ.uprisingMilli),
  });
  const troops = occupied.length + lost.length > 0 ? troopsByState(state, land) : undefined;
  const signed = (milli: number) => `${milli > 0 ? '+' : ''}${Math.round(milli / 10)}%`;
  /** One state's line and its tooltip: where resistance is heading and every cause. */
  const occupationLine = (id: string) => {
    const r = occupationReport(state, land, rules, id, troops)!;
    const line = t(r.annexed ? 'peace.unsettled' : 'peace.occupation', { compliance: pct(r.complianceMilli), resistance: pct(r.resistanceMilli), yield: pct(r.yieldMilli) });
    const why = [
      t('peace.resistanceHeading', { now: pct(r.resistanceMilli), target: pct(r.targetMilli) }),
      ...r.causes.map((c) => t('peace.cause', { name: t(`peace.cause.${c.key}` as TextKey), value: signed(c.milli) })),
      r.sabotageChanceMilli > 0 ? t('peace.sabotageChance', { percent: (r.sabotageChanceMilli / 10).toFixed(1), n: r.sabotages }) : t('peace.sabotageNone', { from: pct(occ.sabotage?.fromMilli ?? 1000) }),
      r.canRise ? t('peace.canRise', { uprising: pct(occ.uprisingMilli) }) : t('peace.cannotRise'),
      r.annexed ? t('peace.unsettledWhy') : '',
    ].filter((x) => x !== '').join('\n') + '\n\n' + occupationWhy;
    return { line, why, hot: r.sabotageDaysAgo >= 0 && r.sabotageDaysAgo <= 30 };
  };
  const row = (id: string, extra?: string) => {
    const { line, why, hot } = occupationLine(id);
    return (
      <li key={id} className="queue-head" title={why} style={{ cursor: 'help' }} data-testid={`occupation-${id}`}>
        <span>{stateName(id)}{extra ? <small className="muted"> ({extra})</small> : null}{hot ? <small className="bad"> {t('peace.sabotaged')}</small> : null}</span>
        <small className="muted">{line}</small>
      </li>
    );
  };
  return (
    <div data-testid="peace">
      {conferences.map((c) => (
        <ConferenceView key={c.loser} conference={c} state={state} land={land} player={player} issue={issue} stateName={stateName} />
      ))}
      <h2>{t('peace.wars')}</h2>
      {enemies.length === 0 && <p className="muted">{t('peace.noWars')}</p>}
      {enemies.length > 0 && bar(player)}
      {blocsOf(state, enemies).map(({ id: enemy, subjects }) => (
        <div key={enemy} className="war" data-testid="war-versus">
          <h3>{t('peace.versus', { name: name(enemy) })}</h3>
          {bar(enemy)}
          {subjects.length > 0 && (
            <details className="more" title={pt('bloc.subjectsWhy', { name: name(enemy), list: subjects.map(name).join(', ') })}>
              <summary>{pt('bloc.subjects', { n: subjects.length })}</summary>
              {subjects.map((s) => <div key={s}>{bar(s)}</div>)}
            </details>
          )}
        </div>
      ))}
      {(occupied.length > 0 || lost.length > 0) && (
        <>
          {occupied.length > 0 && <h2>{t('peace.occupied')}</h2>}
          <ul className="queue">{occupied.map((id) => row(id))}</ul>
          {lost.length > 0 && <h2>{t('peace.lost')}</h2>}
          <ul className="queue">{lost.map((id) => row(id, name(state.occupation[id]!.occupier)))}</ul>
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
      <p className="hint" data-testid="how-to-win">{t('peace.howToWin', { domination: pct(rules.victory.dominationMilli), year: dateFromHour(state.endHour).year })}</p>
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
  const name = (id: string) => countryName(state, id);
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
  // What the list costs so far, and the land as it would stand after it: everything on offer is priced from there.
  const budget = useMemo(() => demandBudget(state, land, rules, loser, player, seat.pointsMilli, draft), [state, state.hour, loser, player, seat.pointsMilli, draft]);
  const unsent = seat.demands !== null ? JSON.stringify(seat.demands) !== JSON.stringify(draft) : draft.length > 0;
  return (
    <section className="conference" data-testid="conference">
      <h2 title={why}>{t('peace.conference', { name: name(loser) })}</h2>
      <p title={why} data-testid="peace-budget">{pt('table.budget', { spent: pts(seat.pointsMilli - budget.leftMilli), points: pts(seat.pointsMilli), left: pts(budget.leftMilli) })}</p>
      <p className="muted">{pt('table.deadline', { date: formatDate(dateFromHour(conference.deadlineHour)) })}</p>
      <p className="muted">{t('peace.seats', { list: conference.seats.map((s) => `${name(s.country)} (${pts(s.pointsMilli)})`).join(', ') })}</p>
      <h3>{t('peace.yourDemands')}</h3>
      {draft.length === 0 && <p className="muted">{t('peace.noDemands')}</p>}
      <ol className="demands">
        {draft.map((d, i) => (
          <li key={i} className={budget.costs[i]! < 0 ? 'bad' : ''} title={budget.costs[i]! < 0 ? pt('table.tooDearWhy') : ''}>
            {label(d)} <small className={budget.costs[i]! < 0 ? 'bad' : 'muted'}>{budget.costs[i]! >= 0 ? t('peace.cost', { cost: pts(budget.costs[i]!) }) : pt('table.draftTooDear', { cost: pts(Math.max(0, demandCost(budget.after, land, rules, loser, player, d))) })}</small> <button onClick={() => setDraft(draft.filter((_, j) => j !== i))}>{t('peace.remove')}</button>
          </li>
        ))}
      </ol>
      <button className="primary" data-testid="peace-submit" onClick={send}>{t('peace.submit')}</button>{' '}
      <button data-testid="peace-advise" title={pt('table.adviseWhy')} onClick={() => setDraft(planPeaceDemands(state, land, rules, conference, player))}>{pt('table.advise')}</button>
      {unsent && <p className="bad" data-testid="peace-unsent">{pt('table.unsent')}</p>}
      {seat.demands !== null && !unsent && <p className="muted">{t('peace.sent')} {conference.seats.some((s) => s.demands === null) ? t('peace.waiting') : ''}</p>}
      <h3 title={costWhy}>{t('peace.offer')}</h3>
      <ul className="queue offers" title={costWhy}>
        {offers.filter((d) => !draft.some((x) => same(x, d))).map((d) => {
          const cost = demandCost(budget.after, land, rules, loser, player, d);
          const held = d.kind === 'take' && heldBy(state, land, d.state, player);
          const dear = cost > budget.leftMilli;
          return (
            <li key={JSON.stringify(d)} className="queue-head">
              <button disabled={cost < 0} className={dear ? 'too-dear' : ''} title={cost < 0 ? wt('why.demand') : dear ? pt('table.tooDearWhy') : ''} data-testid="peace-offer" onClick={() => setDraft([...draft, d])}>{label(d)}</button>
              <small className={dear ? 'bad' : 'muted'}>{cost < 0 ? t('peace.cannot') : dear ? pt('table.tooDear', { cost: pts(cost), left: pts(budget.leftMilli) }) : held ? t('peace.costHeld', { cost: pts(cost) }) : t('peace.cost', { cost: pts(cost) })}</small>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
