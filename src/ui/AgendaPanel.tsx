import { useState, type ReactNode } from 'react';
import { conditionPictureUrl, goalPictureUrl } from './badges';
import {
  HOURS_PER_DAY,
  MILLI,
  MODIFIERS,
  agendaOf,
  dateFromHour,
  formatDate,
  goalBlocker,
  modifierCapped,
  treeOf,
  unmetChecks,
  type AgendaBook,
  type AgendaCheck,
  type AgendaEffect,
  type AgendaGoal,
  type Command,
  type CommandResult,
  type GameState,
  type Modifiers,
} from '../sim';
import { at } from './lang/agendas.en';
import { describeWorldEffect } from './lang/events.en';
import { rt } from './lang/research.en';
import { countryName as nameOf } from './names';

const CARD_W = 150;
const CARD_H = 108;
const GAP_X = 12;
const GAP_Y = 26;

type Status = 'done' | 'current' | 'queued' | 'open' | 'requires' | 'exclusive' | 'unavailable';

interface Props {
  state: GameState;
  book: AgendaBook;
  player: string;
  issue: (command: Command) => CommandResult;
  stateName: (id: string) => string;
  /** The screen's banner (ScreenHead). */
  head: ReactNode;
  onNotice: (text: string) => void;
}

const sign = (n: number) => (n >= 0 ? '+' : '−');
const list = (items: string[]) => items.join(', ');

/** The Agenda screen: the tree, what is under way, the queue and the Conditions in force. */
export function AgendaPanel({ state, book, player, issue, stateName, head, onNotice }: Props) {
  const [focus, setFocus] = useState('');
  const tree = treeOf(book, player);
  const agenda = agendaOf(state, player);
  const countryName = (id: string) => nameOf(state, id);
  if (!tree) return null;
  const goalName = (id: string) => at(`goal.${id}`);

  const statusOf = (goal: AgendaGoal): Status => {
    if (agenda.done.includes(goal.id)) return 'done';
    if (agenda.current === goal.id) return 'current';
    if (agenda.queue.includes(goal.id)) return 'queued';
    const why = goalBlocker(state, book, player, goal.id);
    return why === '' ? 'open' : (why as Status);
  };

  const describeCheck = (c: AgendaCheck): string => {
    switch (c.type) {
      case 'exists': case 'gone': return at(`check.${c.type}`, { country: countryName(c.country) });
      case 'owns': return at('check.owns', { state: stateName(c.state) });
      case 'ownedBy': return at('check.ownedBy', { state: stateName(c.state), country: countryName(c.country) });
      case 'fromYear': return at('check.fromYear', { year: c.year });
      case 'workshopsAtLeast': return at('check.workshopsAtLeast', { count: c.count });
      case 'atWarWith': case 'allied': return at(`check.${c.type}`, { country: countryName(c.country) });
      case 'alarmAtLeast': return at('check.alarmAtLeast', { n: c.milli / 10 });
      case 'ideology': return at('check.ideology', { list: c.ideologies.map((i) => at(`ideology.${i}`)).join(' or ') });
      default: return at(`check.${c.type}`);
    }
  };

  const where = (e: { states?: string[]; fallback?: string }) =>
    e.states && e.states.length > 0 ? at('effect.in', { list: list(e.states.map(stateName)) }) : e.fallback === 'capital' ? at('effect.byCapital') : '';

  const describeModifiers = (mods: Modifiers): string[] =>
    Object.entries(mods).map(([key, milli]) => {
      const value = key === 'dailyMandateMilli' ? Math.abs(milli!) / MILLI : Math.abs(milli!) / 10;
      return at(`modifier.${key}`, { sign: sign(milli!), n: value });
    });

  const describeEffect = (e: AgendaEffect): string[] => {
    switch (e.type) {
      case 'mandate': return [at('effect.mandate', { sign: sign(e.amount), n: Math.abs(e.amount) })];
      case 'build': return [at(`effect.build.${e.building}`, { n: e.count, where: where(e) })];
      case 'slots': return [at('effect.slots', { n: e.count, where: where(e) })];
      case 'resource': return [at('effect.resource', { sign: sign(e.amount), n: Math.abs(e.amount), resource: at(`resource.${e.resource}`), where: where(e) })];
      case 'equipment': return [at('effect.equipment', { n: e.amount, equipment: at(`equipment.${e.equipment}`) })];
      case 'convoys': return [at('effect.convoys', { n: e.amount })];
      case 'researchBonus': return [at('effect.researchBonus', { branch: rt(`research.branch.${e.branch}`), n: e.milli / 10, uses: e.uses === 1 ? at('effect.researchBonus.one') : at('effect.researchBonus.many', { n: e.uses }) })];
      case 'researchSlot': return [at('effect.researchSlot', { n: e.count })];
      case 'stability': case 'warSupport': return [at(`effect.${e.type}`, { sign: sign(e.milli), n: Math.abs(e.milli) / 10 })];
      case 'condition': {
        const length = e.days > 0 ? at('agenda.days', { n: e.days }) : at('agenda.permanent');
        return [`${at('effect.condition', { name: at(`condition.${e.condition}`), length })}: ${list(describeModifiers(book.conditions[e.condition] ?? {}))}`];
      }
      case 'endCondition': return [at('effect.endCondition', { name: at(`condition.${e.condition}`) })];
      case 'annex': return [at('effect.annex', { country: countryName(e.country) }), at('agenda.placeholder')];
      case 'takeStates': return [at('effect.takeStates', { list: list(e.states.map(stateName)) }), at('agenda.placeholder')];
      default: return [describeWorldEffect(e, player, { country: countryName, state: stateName })];
    }
  };

  const pick = (goal: AgendaGoal) => {
    const result = issue({ type: 'agenda.pick', country: player, goal: goal.id });
    if (!result.ok) onNotice(result.reason);
  };

  /** The conditions a goal lacks today, in words ('' for none). */
  const unmet = (goal: AgendaGoal) => list(unmetChecks(state, player, goal).map(describeCheck));

  /** Everything about a goal, for its hover card: where it stands, what it needs and what it gives. */
  const tip = (goal: AgendaGoal, status: Status) => {
    const lines = [`${at(`agenda.status.${status}`)} · ${at('agenda.days', { n: goal.days })}`];
    for (const group of goal.requires ?? []) lines.push(at(group.length > 1 ? 'agenda.requiresAny' : 'agenda.requiresAll', { list: group.map(goalName).join(at('agenda.or')) }));
    if (goal.exclusive) lines.push(at('agenda.rivals', { list: list(goal.exclusive.map(goalName)) }));
    if (goal.available) lines.push(at('agenda.available', { list: list(goal.available.map(describeCheck)) }));
    const waits = status === 'done' || status === 'current' ? '' : unmet(goal);
    if (waits) lines.push(at('agenda.waitsFor', { list: waits }));
    lines.push(at('agenda.rewards'), ...goal.effects.flatMap(describeEffect));
    return lines.join('\n');
  };

  /** A click on a goal that cannot be picked says why. */
  const press = (goal: AgendaGoal, status: Status) => {
    setFocus(goal.id);
    if (status === 'open') return pick(goal);
    if (status === 'done' || status === 'current') return;
    const why = status === 'queued' ? at('agenda.status.queued')
      : status === 'unavailable' ? at('agenda.lacks', { list: unmet(goal) })
      : status === 'exclusive' ? at('agenda.rivals', { list: list((goal.exclusive ?? []).map(goalName)) })
      : (goal.requires ?? []).map((group) => at(group.length > 1 ? 'agenda.requiresAny' : 'agenda.requiresAll', { list: group.map(goalName).join(at('agenda.or')) })).join(' ');
    onNotice(why);
  };

  const width = (Math.max(...tree.goals.map((g) => g.x)) + 1) * (CARD_W + GAP_X);
  const height = (Math.max(...tree.goals.map((g) => g.y)) + 1) * (CARD_H + GAP_Y);
  const left = (g: AgendaGoal) => g.x * (CARD_W + GAP_X);
  const top = (g: AgendaGoal) => g.y * (CARD_H + GAP_Y);
  const byId = new Map(tree.goals.map((g) => [g.id, g]));
  const shown = byId.get(focus) ?? byId.get(agenda.current);
  const currentGoal = byId.get(agenda.current);
  const today = Math.floor(state.hour / HOURS_PER_DAY);

  return (
      <section className="agenda panel" data-testid="agenda-panel">
        {head}
        <header className="agenda-head">
          <h2>{at('agenda.title', { country: countryName(player) })}</h2>
        </header>
        {book.countries[player] === undefined && <p className="sub">{at('agenda.generic')}</p>}
        <div className="agenda-body">
          <div className="agenda-side">
            <h2>{at('agenda.current')}</h2>
            {currentGoal ? (
              <div className="agenda-now">
                <strong>{goalName(currentGoal.id)}</strong>
                <div className="bar"><span style={{ width: `${Math.floor((agenda.daysDone * 100) / currentGoal.days)}%` }} /></div>
                <span className="sub">{at('agenda.daysLeft', { done: agenda.daysDone, days: currentGoal.days })}</span>
                <button title={at('agenda.dropHint')} onClick={() => issue({ type: 'agenda.drop', country: player, index: -1 })}>{at('agenda.drop')}</button>
              </div>
            ) : (
              <p className="sub">{at('agenda.none')}</p>
            )}
            <h2>{at('agenda.queue')}</h2>
            {agenda.queue.length === 0 ? (
              <p className="sub">{at('agenda.queueEmpty', { n: book.rules.maxQueue })}</p>
            ) : (
              <ol className="agenda-queue">
                {agenda.queue.map((id, i) => (
                  <li key={id}>
                    {goalName(id)}{' '}
                    {byId.get(id) && unmet(byId.get(id)!) !== '' && <small className="bad" title={at('agenda.waitsFor', { list: unmet(byId.get(id)!) })}>{at('agenda.waits')}{' '}</small>}
                    <button title={at('agenda.dropHint')} onClick={() => issue({ type: 'agenda.drop', country: player, index: i })}>×</button>
                  </li>
                ))}
              </ol>
            )}
            {(agenda.skipped ?? []).map((s) => (
              <p key={`${s.goal}-${s.day}`} className="sub bad">{at('agenda.skipped', { goal: goalName(s.goal) })}</p>
            ))}
            <h2>{at('agenda.conditions')}</h2>
            {MODIFIERS.some((m) => modifierCapped(state, player, m)) && <p className="sub" title={at('agenda.cappedWhy')}>{at('agenda.capped')}</p>}
            {agenda.conditions.length === 0 ? (
              <p className="sub">{at('agenda.noConditions')}</p>
            ) : (
              agenda.conditions.map((c) => (
                <div key={c.id} className="agenda-condition">
                  <img className="condition-badge" src={conditionPictureUrl(c.id, c.modifiers)} alt="" aria-hidden="true" />
                  <strong>{at(`condition.${c.id}`)}</strong>{' '}
                  <span className="sub">{c.untilDay < 0 ? at('agenda.permanent') : at('agenda.until', { date: formatDate(dateFromHour(c.untilDay * HOURS_PER_DAY)).replace(/^\d\d:\d\d, /, '') })}</span>
                  <ul>{describeModifiers(c.modifiers).map((m) => <li key={m}>{m}</li>)}</ul>
                </div>
              ))
            )}
            {shown && (
              <div className="agenda-detail">
                <img className="goal-badge big" src={goalPictureUrl(shown)} alt="" aria-hidden="true" />
                <h2>{goalName(shown.id)}</h2>
                <p className="sub">{at(`agenda.status.${statusOf(shown)}`)} · {at('agenda.days', { n: shown.days })}</p>
                <p>{at(`goal.${shown.id}.desc`)}</p>
                {(shown.requires ?? []).map((group, i) => (
                  <p key={i} className="sub">{at(group.length > 1 ? 'agenda.requiresAny' : 'agenda.requiresAll', { list: group.map(goalName).join(at('agenda.or')) })}</p>
                ))}
                {shown.exclusive && <p className="sub">{at('agenda.rivals', { list: list(shown.exclusive.map(goalName)) })}</p>}
                {shown.available && <p className="sub">{at('agenda.available', { list: list(shown.available.map(describeCheck)) })}</p>}
                {shown.bypass && <p className="sub">{at('agenda.bypass', { list: list(shown.bypass.map(describeCheck)) })}</p>}
                <h3>{at('agenda.rewards')}</h3>
                <ul>{shown.effects.flatMap(describeEffect).map((line, i) => <li key={i}>{line}</li>)}</ul>
              </div>
            )}
          </div>
          <div className="agenda-tree">
            <div style={{ position: 'relative', width, height }}>
              <svg width={width} height={height} className="agenda-lines">
                {tree.goals.flatMap((g) =>
                  (g.requires ?? []).flatMap((group) =>
                    group.map((parentId) => {
                      const p = byId.get(parentId);
                      if (!p) return null;
                      const x1 = left(p) + CARD_W / 2, y1 = top(p) + CARD_H, x2 = left(g) + CARD_W / 2, y2 = top(g);
                      const mid = (y1 + y2) / 2;
                      return <path key={`${g.id}-${parentId}`} d={`M${x1},${y1} V${mid} H${x2} V${y2}`} className={group.length > 1 ? 'any' : ''} />;
                    }),
                  ),
                )}
              </svg>
              {tree.goals.map((g) => {
                const status = statusOf(g);
                return (
                  <button
                    key={g.id}
                    className={`agenda-card ${status}`}
                    style={{ left: left(g), top: top(g), width: CARD_W, height: CARD_H }}
                    onMouseEnter={() => setFocus(g.id)}
                    onFocus={() => setFocus(g.id)}
                    onClick={() => press(g, status)}
                    title={tip(g, status)}
                  >
                    <img className="goal-badge" src={goalPictureUrl(g)} alt="" aria-hidden="true" loading="lazy" />
                    <span className="plate">
                    <span className="name">{goalName(g.id)}</span>
                    <span className="meta">
                      {status === 'current' ? at('agenda.daysLeft', { done: agenda.daysDone, days: g.days }) : status === 'queued' ? `${at('agenda.status.queued')} ${agenda.queue.indexOf(g.id) + 1}` : at('agenda.days', { n: g.days })}
                      {g.exclusive ? ' ⇄' : ''}
                      {(status === 'open' || status === 'queued') && unmet(g) !== '' ? ' ⏳' : ''}
                    </span>
                    </span>
                    {status === 'current' && <span className="progress" style={{ width: `${Math.floor((agenda.daysDone * 100) / g.days)}%` }} />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
        <p className="sub agenda-today">{formatDate(dateFromHour(today * HOURS_PER_DAY)).replace(/^\d\d:\d\d, /, '')}</p>
      </section>
  );
}
