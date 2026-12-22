import { useState } from 'react';
import { MILLI, overlordOf, statesOf, type Demand, type GameState } from '../sim';
import { CountryOptions } from './CountryOptions';
import { t } from './lang/en';
import { locale } from './lang/language';
import { pt } from './lang/peace.en';
import { countryName } from './names';
import type { PeaceNews } from './peaceNews';

const LIST_MAX = 12;
const pts = (milli: number) => (milli / MILLI).toLocaleString(locale(), { maximumFractionDigits: 1 });

interface Props {
  news: PeaceNews;
  state: GameState;
  player: string;
  stateName: (id: string) => string;
  agendaTrees: Record<string, string>;
  online: boolean;
  ironman: boolean;
  onClose: () => void;
  onPick: (country: string) => void;
  onLoad: () => void;
  onNew: () => void;
  onTreaty: () => void;
}

/** The end of a war, said plainly and in the middle of the screen: your surrender, what a peace took from you or gave you, and what you can do next. */
export function PeaceCard({ news, state, player, stateName, agendaTrees, online, ironman, onClose, onPick, onLoad, onNew, onTreaty }: Props) {
  const name = (id: string) => countryName(state, id);
  const list = (items: string[]) => (items.length > LIST_MAX ? `${items.slice(0, LIST_MAX).join(', ')} ${pt('card.more', { n: items.length - LIST_MAX })}` : items.join(', '));
  const left = statesOf(state, player);
  const lord = overlordOf(state, player);
  const lost = news.kind !== 'settled' || news.role !== 'winner';
  const winners = news.kind === 'beaten' ? news.winners : news.kind === 'settled' ? (news.record.seats ?? []).map((s) => s.country) : [news.winner];
  const [other, setOther] = useState([lord, ...winners].find((id) => id && id !== player && state.countries[id]) ?? '');

  /** Results or refusals grouped into lines, one winner's states together. */
  const lines = (items: { country: string; demand: Demand }[]) => {
    const takes = new Map<string, string[]>();
    const rest: string[] = [];
    for (const { country, demand } of items) {
      if (demand.kind === 'take') takes.set(country, [...(takes.get(country) ?? []), stateName(demand.state)]);
      else if (demand.kind === 'annex') rest.push(pt('card.lost.annexed', { winner: name(country) }));
      else if (demand.kind === 'liberate') rest.push(pt('card.lost.liberated', { winner: name(country), target: name(demand.country) }));
      else rest.push(t('peace.result.puppet', { winner: name(country), name: news.kind === 'settled' ? name(news.record.loser) : '' }));
    }
    return [...[...takes].map(([winner, states]) => pt('card.lost.took', { winner: name(winner), list: list(states) })), ...rest];
  };
  const demandName = (d: Demand, loser: string) => (d.kind === 'take' ? t('peace.take', { state: stateName(d.state) }) : d.kind === 'annex' ? t('peace.annex', { name: name(loser) }) : d.kind === 'puppet' ? t('peace.puppet', { name: name(loser) }) : t('peace.liberate', { name: name(d.country) }));
  const bullets = (items: string[]) => <ul>{items.map((x) => <li key={x}>{x}</li>)}</ul>;

  let title = '', body = null;
  if (news.kind === 'beaten') {
    const forces = (['formations', 'fleets', 'wings'] as const).map((k) => [k, news[k]] as const).filter(([, n]) => n > 0);
    title = pt('card.beaten.title', { name: name(player) });
    body = <>
      <p>{pt('card.beaten.text', { winners: list(news.winners.map(name)) })}</p>
      {forces.length > 0 && <p>{pt('card.beaten.forces', { list: forces.map(([k, n]) => pt(`card.beaten.${k}`, { n })).join(', ') })}</p>}
      <p className="muted">{pt('card.beaten.next')}</p>
    </>;
  } else if (news.kind === 'gone') {
    title = pt('card.gone.title', { name: name(player) });
    body = <p>{news.winner ? pt('card.gone.text', { winner: name(news.winner) }) : pt('card.gone.textNobody')}</p>;
  } else {
    const { record, role } = news;
    const passed = new Map<string, string[]>();
    for (const x of record.passed ?? []) passed.set(x.to, [...(passed.get(x.to) ?? []), name(x.country)]);
    const passedLines = [...passed].map(([to, who]) => pt('card.lost.passed', { list: list(who), to: name(to) }));
    if (role === 'subject') {
      title = pt('card.passed.title');
      body = <p>{pt('card.passed.text', { from: name(record.loser), to: lord ? name(lord) : '' })}</p>;
    } else if (role === 'loser') {
      title = left.length === 0 ? pt('card.gone.title', { name: name(player) }) : pt('card.lost.title', { name: name(player) });
      const gone = [...lines(record.results.filter((r) => r.demand.kind !== 'puppet')), ...passedLines];
      body = <>
        {gone.length > 0 ? <><h2>{pt('card.lost.title2')}</h2>{bullets(gone)}</> : <p>{pt('card.lost.nothing')}</p>}
        {left.length > 0 ? <p>{pt('card.lost.kept', { n: left.length })} <strong data-testid="peace-card-overlord">{lord ? pt('card.lost.overlord', { name: name(lord) }) : pt('card.lost.free')}</strong></p> : <p>{pt('card.gone.textNobody')}</p>}
      </>;
    } else {
      title = pt('card.won.title', { name: name(record.loser) });
      const mine = record.results.filter((r) => r.country === player);
      const seat = record.seats?.find((s) => s.country === player);
      const refused = (record.refused ?? []).filter((r) => r.country === player && !(r.demand.kind === 'take' && state.states[r.demand.state]?.owner === player) && !(r.demand.kind === 'annex' && mine.length > 0 && statesOf(state, record.loser).length === 0));
      const got = [...lines(mine), ...[...passed].filter(([to]) => to === player).map(([, who]) => pt('card.lost.passed', { list: list(who), to: name(player) }))];
      const others = [...lines(record.results.filter((r) => r.country !== player)), ...[...passed].filter(([to]) => to !== player).map(([to, who]) => pt('card.lost.passed', { list: list(who), to: name(to) }))];
      body = <>
        {record.advised?.includes(player) && <p className="bad">{pt('card.won.advised')}</p>}
        {got.length > 0 ? <><h2>{pt('card.won.got')}</h2>{bullets(got)}</> : <p>{pt('card.won.nothing')}</p>}
        {seat && <p className="muted">{pt('card.won.spent', { spent: pts(seat.spentMilli), points: pts(seat.pointsMilli) })}</p>}
        {refused.length > 0 && <><h2>{pt('card.won.refused')}</h2><ul data-testid="peace-card-refused">{refused.map((r, i) => <li key={i}>{demandName(r.demand, record.loser)}: {pt(`card.won.why.${r.why}`)}</li>)}</ul></>}
        {others.length > 0 && <><h2>{pt('card.won.others')}</h2>{bullets(others)}</>}
      </>;
    }
  }
  const over = left.length === 0;
  return (
    <div className="overlay peace-overlay" role="dialog" aria-modal="true" aria-label={title} data-testid="peace-card" data-kind={news.kind === 'settled' ? news.role : news.kind}>
      <section className="panel start-panel peace-card">
        <img className="event-picture" src={`${import.meta.env.BASE_URL}art/events/event-${news.kind === 'settled' ? 'peace' : 'surrender'}.webp`} alt="" />
        <h1>{title}</h1>
        {body}
        <div className="build">
          <button className="primary" autoFocus onClick={onClose} data-testid="peace-card-on">{pt(over ? 'card.watchOn' : 'card.playOn')}</button>
          {news.kind === 'settled' && !over && <button onClick={onTreaty}>{pt('card.treaties')}</button>}
          {lost && !online && <>
            <button onClick={onLoad} data-testid="peace-card-load">{pt('card.load')}</button>
            <button onClick={onNew} data-testid="peace-card-new">{pt('card.new')}</button>
          </>}
        </div>
        {lost && !online && !ironman && (
          <p className="play-as">
            <label>{pt('card.pick')}{' '}
              <select value={other} onChange={(e) => setOther(e.target.value)} data-testid="peace-card-country">
                <CountryOptions state={state} agendaTrees={agendaTrees} also={other} />
              </select>
            </label>{' '}
            <button onClick={() => onPick(other)} data-testid="peace-card-pick">{pt('card.pickGo')}</button>
          </p>
        )}
      </section>
    </div>
  );
}
