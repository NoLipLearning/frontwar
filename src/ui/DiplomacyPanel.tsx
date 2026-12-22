import { et, hasEventText } from './lang/events.en';
import { mergeNews } from './mergeNews';
import { locale } from './lang/language';
import { useEffect, useMemo, useState } from 'react';
import { askConfirm } from './confirm';
import { Flag } from './Flag';
import {
  MILLI,
  alliesToCall,
  dateFromHour, formatDate,
  factoryTotals,
  isAlive,
  stabilityOf,
  warSupportOf,
  overlordOf,
  sortedIds,
  factionOf,
  guarantees,
  hasPact,
  hasWarGoal,
  isAtWar,
  isJustifying,
  justifyAlarmMilli,
  justifyDays,
  seeksTreaty,
  strategyOf,
  treatyDoubt,
  treatyUntil,
  underTreaty,
  warSides,
  type Command,
  type CommandResult,
  type GameState,
  type LandData,
  type PoliticalEvent, governsFromExile } from '../sim';
import { DiplomacyDepth, PeaceOffers } from './DiplomacyDepth';
import { dpt } from './lang/diplomacy.en';
import { en, t, type TextKey } from './lang/en';
import { IDEOLOGY_COLOURS, PopularityBar, explain, ideologyName } from './PoliticsPanel';
import { POLITICS_RULES, RULES } from './useGame';
import { Portrait } from './Portrait';
import { ArtIcon } from './Art';
import { wt } from './lang/war.en';
import { checkOrder } from './refusals';
import { countryName, stateLabel } from './names';
import { blocNames, blocsOf } from './blocs';
import { pt } from './lang/peace.en';

interface Props {
  state: GameState;
  player: string;
  issue: (command: Command) => CommandResult;
  /** The country that owns the province picked on the map, or ''. */
  target: string;
  /** A country's map colour, for its flag. */
  colourOf: (id: string) => readonly [number, number, number] | undefined;
  /** The map as armies see it: needed for demands, peace offers and expeditions. */
  land?: LandData;
  stateName?: (id: string) => string;
}

const num = (milli: number) => (milli / MILLI).toLocaleString(locale(), { maximumFractionDigits: 1 });
const pct = (milli: number) => (milli / 10).toLocaleString(locale(), { maximumFractionDigits: 1 });
const when = (day: number) => formatDate(dateFromHour(day * 24)).replace(/^\d\d:\d\d, /, '');

/** Ties between two countries, from the first's point of view, as language keys. */
export function relations(state: GameState, me: string, other: string): string[] {
  const out: string[] = [];
  if (isAtWar(state, me, other)) out.push('rel.war');
  if (factionOf(state, me)?.members.includes(other)) out.push('rel.faction');
  if (hasPact(state, me, other)) out.push('rel.pact');
  if (underTreaty(state, me, other)) out.push('rel.treaty');
  if (guarantees(state, me, other)) out.push('rel.youGuarantee');
  if (guarantees(state, other, me)) out.push('rel.guaranteesYou');
  if (overlordOf(state, other) === me) out.push('rel.subject');
  if (overlordOf(state, me) === other) out.push('rel.overlord');
  if (isJustifying(state, other, me)) out.push('rel.theyJustify');
  if (hasWarGoal(state, other, me) && !isAtWar(state, me, other)) out.push('rel.theyHaveGoal');
  return out;
}

export function newsLine(state: GameState, e: PoliticalEvent): string {
  const name = (id: string) => countryName(state, id);
  const detail = e.kind === 'election' || e.kind === 'takeover' || e.kind === 'civilWar' || e.kind === 'civilWarEnded' ? ideologyName(e.detail).toLowerCase() : e.detail;
  // The event names the country that crosses first and the one whose land it is second; the sentence is the other way round.
  if (e.kind === 'access') return t(e.detail === 'on' ? 'news.access.on' : 'news.access.off', { a: name(e.b), b: name(e.a) });
  if (e.kind === 'declined' || e.kind === 'noAnswer') {
    const [what, why] = e.detail.split('.');
    const line = t(`news.${e.kind}.${what}` as TextKey, { a: name(e.a), b: name(e.b) });
    return why && `doubt.${why}` in en ? t('news.declined.because', { line, why: t(`doubt.${why}` as TextKey) }) : line;
  }
  // `detail` is who is fought (several when merged); news from older saves has none.
  if (e.kind === 'joinedWar' && e.detail) return t('news.joinedWar.against', { a: name(e.a), b: name(e.b), enemy: e.detail.split(',').map(name).join(', ') });
  if (e.kind === 'landCeded') {
    const [ids, all] = e.detail.split('|');
    const states = ids!.split(',').map(stateLabel);
    const more = Number(all) - states.length;
    const list = states.join(', ');
    return t('news.landCeded', { a: name(e.a), b: name(e.b), detail: more > 0 ? t('news.andMore', { list, n: more }) : list });
  }
  if (hasEventText(`news.${e.kind}`) && !(`news.${e.kind}` in en)) return et(`news.${e.kind}`, { a: name(e.a), b: name(e.b), detail });
  return t(`news.${e.kind}` as TextKey, { a: name(e.a), b: name(e.b), detail });
}

/** Alarm, the picked country and what can be done with it, the player's faction, offers and world news. */
export function DiplomacyPanel({ state, player, issue, target, colourOf, land, stateName = (id) => id }: Props) {
  const [factionName, setFactionName] = useState('');
  const rules = POLITICS_RULES;
  const me = state.politics[player];
  if (!me) return null;
  const name = (id: string) => countryName(state, id);
  const check = (command: Command) => checkOrder(state, command, RULES, land);
  const act = (command: Command) => issue(command);
  // The country in hand: one picked from the list here, else the one picked on the map.
  const [picked, setPicked] = useState('');
  const [find, setFind] = useState('');
  useEffect(() => setPicked(''), [target]);
  const chosen = picked || target;
  const other = chosen && chosen !== player ? chosen : '';
  const totals = useMemo(() => factoryTotals(state), [Math.floor(state.hour / 720)]);
  const BAD = ['rel.war', 'rel.theyJustify', 'rel.theyHaveGoal'];
  const countries = sortedIds(state.countries)
    .filter((id) => id !== player && isAlive(state, id) && countryName(state, id).toLowerCase().includes(find.trim().toLowerCase()))
    .map((id) => ({ id, rel: relations(state, player, id), size: totals[id] ?? 0 }))
    .sort((a, b) => Number(b.rel.includes('rel.war')) - Number(a.rel.includes('rel.war')) || Number(b.rel.includes('rel.war') && !overlordOf(state, b.id)) - Number(a.rel.includes('rel.war') && !overlordOf(state, a.id)) || Number(b.rel.length > 0) - Number(a.rel.length > 0) || b.size - a.size || (a.id < b.id ? -1 : 1));
  const op = other ? state.politics[other] : undefined;
  const myFaction = factionOf(state, player);
  const newFactionName = (rules.ai?.factionNames[player] ?? rules.ai?.factionNames.default ?? '{leader}').replace('{leader}', name(player)).slice(0, rules.faction.maxNameLength);
  const theirFaction = other ? factionOf(state, other) : undefined;
  const rel = other ? relations(state, player, other) : [];
  const justifying = op ? me.justifying.find((j) => j.target === other) : undefined;
  const goal = op && !isAtWar(state, player, other) ? me.warGoals.find((g) => g.target === other) : undefined;
  const offers = state.diplomacy.offers.filter((o) => o.to === player);
  const news = mergeNews(state.diplomacy.events, (c) => (c === player ? 0 : state.countries[c]?.overlord ? 2 : 1)).reverse().slice(0, 20);
  const enemyOf = (o: (typeof offers)[number]) => {
    const c = state.conflicts.find((w) => w.id === o.war);
    return c ? (o.side === 'attackers' ? c.defenderLeader : c.attackerLeader) : '';
  };
  const callWhy = (o: (typeof offers)[number]) => {
    const cost = rules.callToArms?.declineCostMilli ?? 0;
    return t('diplomacy.callWhy', { days: o.untilDay - Math.floor(state.hour / 24), cost: factionOf(state, player)?.members.includes(o.from) ? num(cost) : '0' });
  };

  const Button = ({ command, label, why, danger, testId }: { command: Command; label: string; why?: string; danger?: boolean; testId?: string }) => {
    const result = check(command);
    return (
      <button className={`dip-action${danger ? ' danger' : ''}`} disabled={!result.ok} title={[why, result.ok ? '' : result.reason].filter(Boolean).join('\n')} data-testid={testId} onClick={() => {
        if (command.type === 'diplomacy.declareWar') askConfirm(t('confirm.war', { name: countryName(state, command.target) }), () => act(command));
        else if (command.type === 'treaty.break' && rules.treaty) askConfirm(pt('treatyBreak.confirm', { name: name(command.target), mandate: num(rules.treaty.breakMandateMilli), stability: pct(-rules.treaty.breakStabilityMilli), alarm: pct(rules.treaty.breakAlarmMilli) }), () => act(command), pt('treatyBreak.yes'));
        else act(command);
      }}>
        <span>{label}</span>
        <span className={`dip-mark ${result.ok ? 'good' : 'bad'}`} aria-hidden="true">{result.ok ? '\u2714' : '\u2716'}</span>
      </button>
    );
  };

  return (
    <div data-testid="diplomacy">
      {/* What waits for the player's answer comes first. */}
      <div data-testid="diplomacy-offers">
        <PeaceOffers state={state} player={player} issue={act} name={name} />

        {offers.length > 0 && (
          <>
            <h2>{t('diplomacy.offers')}</h2>
            <ul className="queue" data-testid="offers">
              {offers.map((o) => (
                <li key={o.id} className="queue-head">
                  <span title={o.kind === 'callToArms' ? callWhy(o) : undefined}>
                    {o.kind === 'callToArms'
                      ? t('diplomacy.offer.call', { from: name(o.from), enemy: name(enemyOf(o)) })
                      : t(o.kind === 'invite' ? 'diplomacy.offer.invite' : governsFromExile(state, o.from) ? 'diplomacy.offer.requestExile' : 'diplomacy.offer.request', { from: name(o.from), faction: state.diplomacy.factions[o.faction]?.name ?? '' })}
                  </span>
                  <span>
                    <button onClick={() => act({ type: 'diplomacy.answer', country: player, offer: o.id, accept: true })}>{t('diplomacy.accept')}</button>
                    <button onClick={() => act({ type: 'diplomacy.answer', country: player, offer: o.id, accept: false })}>{t('diplomacy.decline')}</button>
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      <h2>{t('diplomacy.target')}</h2>
      {!chosen && <p className="muted">{t('diplomacy.pick')}</p>}
      {chosen === player && <p className="muted">{t('diplomacy.you')}</p>}
      {op && (
        <div className="diplomacy-target">
          <div className="country-head">
            <Flag id={other} colour={colourOf(other)} className="country-flag" />
            {op.headOfGovernment && <Portrait name={op.headOfGovernment} small />}
            <div>
              <h3 data-testid="diplomacy-target">{name(other)}</h3>
              <p className="muted">
                <span className="dot" style={{ background: `rgb(${IDEOLOGY_COLOURS[op.ideology]?.join(',')})` }} /> {ideologyName(op.ideology)}
                {op.headOfGovernment ? ` · ${op.headOfGovernment}` : ''}
                {theirFaction ? ` · ${theirFaction.name}` : ''}
              </p>
            </div>
          </div>
          {POLITICS_RULES && (() => {
            const stab = stabilityOf(state, POLITICS_RULES, other);
            const ws = warSupportOf(state, POLITICS_RULES, other);
            return (
              <p className="dip-morale" data-testid="their-morale">
                <span title={`${t('diplomacy.stability', { n: Math.round(stab.totalMilli / 10) })}\n${explain(stab, 'percent')}`}><ArtIcon id="stability" />{t('diplomacy.stability', { n: Math.round(stab.totalMilli / 10) })}</span>
                <span title={`${t('diplomacy.warSupport', { n: Math.round(ws.totalMilli / 10) })}\n${explain(ws, 'percent')}`}><ArtIcon id="warSupport" />{t('diplomacy.warSupport', { n: Math.round(ws.totalMilli / 10) })}</span>
              </p>
            );
          })()}
          <PopularityBar popularity={op.popularity} />
          <p className="chips" data-testid="relations" aria-label={t('diplomacy.relations')}>
            {rel.length === 0 ? <span className="chip muted">{t('diplomacy.none')}</span> : rel.map((k) => <span key={k} className={`chip ${BAD.includes(k) ? 'bad' : 'good'}`}>{t(k as TextKey)}</span>)}
          </p>
          {justifying && (
            <p data-testid="justifying">
              {t('diplomacy.justifying', { days: justifying.daysLeft })}{' '}
              <button onClick={() => act({ type: 'diplomacy.cancelJustify', country: player, target: other })}>{t('diplomacy.cancel')}</button>
            </p>
          )}
          {goal && <p className="good" data-testid="war-goal">{t('diplomacy.warGoal', { date: when(goal.untilDay) })}{underTreaty(state, player, other) ? ` ${t('diplomacy.warGoalTreaty')}` : ''}</p>}
          <div className="build">
            {!justifying && !goal && !isAtWar(state, player, other) && (
              <Button
                command={{ type: 'diplomacy.justify', country: player, target: other }}
                label={t('diplomacy.justify', { cost: num(rules.justify.costMilli) })}
                why={t('diplomacy.justifyWhy', { days: justifyDays(state, rules, player, other), cost: num(rules.justify.costMilli), alarm: pct(justifyAlarmMilli(state, rules, other)) })}
                testId="justify"
              />
            )}
            {!isAtWar(state, player, other) && (
              <Button
                command={{ type: 'diplomacy.declareWar', country: player, target: other }}
                label={t('diplomacy.declare')}
                why={(() => {
                  const s = warSides(state, player, other, rules);
                  const asked = [...s.called.attackers, ...s.called.defenders];
                  return t('diplomacy.sides', { ours: blocNames(state, s.attackers), theirs: blocNames(state, s.defenders) }) + (asked.length > 0 ? ' ' + t('diplomacy.sidesCalled', { called: asked.map(name).join(', ') }) : '');
                })()}
                danger
                testId="diplomacy-declare-war"
              />
            )}
            {rules.treaty && !isAtWar(state, player, other) && (underTreaty(state, player, other) ? (
              <>
                <span className="good" data-testid="treaty"> {et('treaty.holds', { date: when(treatyUntil(state, player, other)) })} </span>
                <Button
                  command={{ type: 'treaty.break', country: player, target: other }}
                  label={et('treaty.break')}
                  why={et('treaty.breakWhy', { mandate: num(rules.treaty.breakMandateMilli), stability: pct(-rules.treaty.breakStabilityMilli), alarm: pct(rules.treaty.breakAlarmMilli) })}
                  danger
                  testId="treaty-break"
                />
              </>
            ) : (
              <Button
                command={{ type: 'treaty.offer', country: player, target: other }}
                label={et('treaty.offer')}
                why={et('treaty.offerWhy', { cost: num(rules.treaty.offerCostMilli), name: name(other), years: Math.round(rules.treaty.days / 365) }) + '\n' + (() => {
                  const book = RULES.strategy;
                  const doubt = treatyDoubt(state, rules, other, player, !!book && seeksTreaty(state, strategyOf(book, other), player), land);
                  return doubt ? t('diplomacy.wouldRefuse', { why: t(`doubt.${doubt}` as TextKey) }) : t('diplomacy.wouldSign');
                })()}
                testId="treaty-offer"
              />
            ))}
            {guarantees(state, player, other) ? (
              <Button command={{ type: 'diplomacy.endGuarantee', country: player, target: other }} label={t('diplomacy.endGuarantee')} />
            ) : (
              <Button command={{ type: 'diplomacy.guarantee', country: player, target: other }} label={t('diplomacy.guarantee', { cost: num(rules.guarantee.costMilli) })} why={t('diplomacy.guaranteeWhy')} testId="guarantee" />
            )}
            {!isAtWar(state, player, other) && <Button command={{ type: 'access.ask', country: player, target: other }} label={wt('access.ask', { name: name(other) })} testId="dip-ask-access" />}
            {!isAtWar(state, player, other) && ((state.diplomacy.accessGrants ?? []).includes(`${other}>${player}`)
              ? <Button command={{ type: 'access.grant', country: player, target: other, on: false }} label={wt('access.revoke', { name: name(other) })} testId="dip-revoke-access" />
              : <Button command={{ type: 'access.grant', country: player, target: other, on: true }} label={wt('access.give', { name: name(other) })} testId="dip-give-access" />)}
            {myFaction?.leader === player && !myFaction.members.includes(other) && (
              <Button command={{ type: 'diplomacy.invite', country: player, target: other }} label={t('diplomacy.invite')} testId="invite" />
            )}
            {theirFaction && !myFaction && (
              <Button command={{ type: 'diplomacy.askToJoin', country: player, faction: theirFaction.id }} label={t('diplomacy.askToJoin', { name: theirFaction.name })} />
            )}
          </div>
          <DiplomacyDepth state={state} player={player} other={other} land={land} rules={rules} issue={act} check={check} name={name} stateName={stateName} ideologyName={ideologyName} />
        </div>
      )}

      <h2>{t('diplomacy.countries')}</h2>
      <input className="country-find" value={find} placeholder={t('diplomacy.find')} aria-label={t('diplomacy.find')} onChange={(e) => setFind(e.target.value)} />
      <ul className="country-list" data-testid="country-list">
        {countries.map((c) => {
          const p = state.politics[c.id];
          return (
            <li key={c.id}>
              <button className={c.id === other ? 'active' : ''} aria-pressed={c.id === other} onClick={() => setPicked(c.id)} title={t('diplomacy.rowWhy', { name: name(c.id), ideology: p ? ideologyName(p.ideology) : '', n: c.size })}>
                <Flag id={c.id} colour={colourOf(c.id)} className="country-flag" />
                <span className="country-name">{name(c.id)}</span>
                {c.rel.slice(0, 2).map((k) => <span key={k} className={`chip ${BAD.includes(k) ? 'bad' : 'good'}`}>{t(`${k}.short` as TextKey)}</span>)}
                {p && <span className="dot" style={{ background: `rgb(${IDEOLOGY_COLOURS[p.ideology]?.join(',')})` }} />}
              </button>
            </li>
          );
        })}
      </ul>

      <h2>{t('diplomacy.myFaction')}</h2>
      {myFaction ? (
        <>
          <div className="faction-card" data-testid="my-faction">
            <div className="faction-title"><strong>{myFaction.name}</strong><small>{t('faction.members', { n: myFaction.members.length })}</small></div>
            <ul className="faction-members" data-testid="faction-members">
              {(() => {
                const weight: Record<string, number> = {};
                for (const id in state.states) {
                  const st = state.states[id]!;
                  if (myFaction.members.includes(st.owner)) weight[st.owner] = (weight[st.owner] ?? 0) + st.workshops + st.arsenals;
                }
                const total = Math.max(1, myFaction.members.reduce((n, m) => n + (weight[m] ?? 0), 0));
                return [...myFaction.members].sort((a, b) => (weight[b] ?? 0) - (weight[a] ?? 0) || (a < b ? -1 : 1)).map((m) => {
                  const share = Math.round(((weight[m] ?? 0) * 100) / total);
                  return (
                    <li key={m} className={m === myFaction.leader ? 'leader' : ''}>
                      <Flag id={m} colour={colourOf(m)} className="country-flag" />
                      <span className="faction-name">{m === myFaction.leader && <span className="crown" title={t('diplomacy.leader')}>♛</span>}{name(m)}</span>
                      <span className="faction-share" title={t('faction.shareWhy', { n: share, f: weight[m] ?? 0 })}><span className="bar"><span style={{ width: `${share}%` }} /></span><small>{share}%</small></span>
                      {myFaction.leader === player && rules.relations && m !== player && (
                        <span className="faction-actions">
                          <Button command={{ type: 'faction.handOver', country: player, target: m }} label={dpt('faction.handOver')} why={dpt('faction.handOverWhy', { n: Math.round(rules.relations!.handOverMilli / MILLI) })} />
                          <Button command={{ type: 'faction.kick', country: player, target: m }} label={dpt('faction.kick')} why={dpt('faction.kickWhy', { cost: num(rules.relations!.faction.kickCostMilli), insult: Math.round(rules.relations!.insults.kicked / MILLI) })} danger />
                        </span>
                      )}
                    </li>
                  );
                });
              })()}
            </ul>
          </div>
          <button data-testid="leave-faction" onClick={() => askConfirm(t('confirm.leaveFaction', { faction: myFaction.name, days: rules.faction.rejoinWaitDays ?? 0 }), () => act({ type: 'diplomacy.leaveFaction', country: player }), t('diplomacy.leave'))}>{t('diplomacy.leave')}</button>
        </>
      ) : (
        <>
          <p className="muted">{t('diplomacy.noFaction')}</p>
          <div className="build">
            <input value={factionName} placeholder={newFactionName} aria-label={t('diplomacy.factionName')} maxLength={rules.faction.maxNameLength} onChange={(e) => setFactionName(e.target.value)} />
            <Button command={{ type: 'diplomacy.createFaction', country: player, name: factionName.trim() || newFactionName }} label={t('diplomacy.found', { cost: num(rules.faction.createCostMilli) })} testId="found-faction" />
          </div>
        </>
      )}

      {state.conflicts.length > 0 && (
        <>
          <h2>{t('diplomacy.wars')}</h2>
          <ul className="queue" data-testid="wars">
            {state.conflicts.map((c) => (
              <li key={c.id} className="queue-head" title={t('diplomacy.warWhy', { members: blocsOf(state, [...c.attackers, ...c.defenders]).map((b) => b.id).map((m) => `${name(m)}: ${t(`war.why.${c.why[m] ?? 'leader'}` as TextKey)}`).join('; ') })}>
                <span>
                  {t('diplomacy.warLine', { attackers: blocNames(state, c.attackers), defenders: blocNames(state, c.defenders), since: when(c.sinceDay) })}
                  {c.limited ? ` ${t('diplomacy.warLimited')}` : ''}
                </span>
                {alliesToCall(state, c.id, player).length > 0 && !c.limited && (
                  <Button command={{ type: 'diplomacy.callAllies', country: player, war: c.id }} label={t('diplomacy.callAllies')} why={t('diplomacy.callAlliesWhy', { allies: alliesToCall(state, c.id, player).map(name).join(', ') })} testId="call-allies" />
                )}
              </li>
            ))}
          </ul>
        </>
      )}

      <h2>{t('diplomacy.news')}</h2>
      {news.length === 0 && <p className="muted">{t('diplomacy.noNews')}</p>}
      <ul className="news" data-testid="news">
        {news.map((e, i) => (
          <li key={`${e.day}-${i}`}>
            <span className="muted">{when(e.day)}</span> {newsLine(state, e)}
          </li>
        ))}
      </ul>
    </div>
  );
}
