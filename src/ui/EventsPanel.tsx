import type { Command, CommandResult, DecisionRule, EventsData, GameState, LandData, PoliticsRules } from '../sim';
import { conflictById, dateFromHour, decisionCheck, eventRuleOf, factionOf, governsFromExile } from '../sim';
import { t, type TextKey } from './lang/en';
import { describeWorldEffect, et, eventKey, type Names } from './lang/events.en';
import { decisionPictureUrl, eventPictureUrl } from './eventPictures';
import { CloseButton } from './Hud';
import { plainReason, tipFor } from './refusals';
import { countryName as nameOf } from './names';
import { RULES } from './useGame';
import { pt } from './lang/peace.en';

const DECISION_GROUPS = ['national', 'war', 'peace', 'general'] as const;

/** The heading a decision is listed under: its country's own, war, peace, or for anyone at any time. */
const decisionGroup = (d: DecisionRule): (typeof DECISION_GROUPS)[number] => (d.countries ? 'national' : d.atWarOnly ? 'war' : d.atPeaceOnly ? 'peace' : 'general');

const dayText = (day: number) => {
  const d = dateFromHour(day * 24);
  return `${d.day}.${d.month}.${d.year}`;
};

/** What it takes to get out of a treaty once signed. */
const breaking = (rules?: PoliticsRules) => (rules?.treaty ? ` ${t('offer.treaty.breaking', { days: rules.treaty.minBreakDays ?? 0, n: rules.treaty.breakMandateMilli / 1000, stability: Math.abs(rules.treaty.breakStabilityMilli) / 10 })}` : '');

/** One call to arms, faction invitation or request to join, with what each answer does and its last day. */
function OfferCard({ state, rules, player, offer, issue }: { state: GameState; rules?: PoliticsRules; player: string; offer: GameState['diplomacy']['offers'][number]; issue: (c: Command) => CommandResult }) {
  const name = (id: string) => nameOf(state, id);
  const conflict = offer.kind === 'callToArms' ? conflictById(state, offer.war ?? -1) : undefined;
  const faction = state.diplomacy.factions[offer.faction];
  const enemy = conflict ? name(offer.side === 'attackers' ? conflict.defenderLeader : conflict.attackerLeader) : '';
  const values = { from: name(offer.from), enemy, faction: faction?.name ?? '', leader: faction ? name(faction.leader) : '' };
  const cost = offer.kind === 'callToArms' && !offer.renewed && factionOf(state, player)?.members.includes(offer.from) ? (rules?.callToArms?.declineCostMilli ?? 0) / 1000 : 0;
  const answers = [
    { accept: true, label: t(`offer.${offer.kind}.accept` as TextKey, values), does: t(`offer.${offer.kind}.acceptDoes` as TextKey, values) },
    { accept: false, label: t(`offer.${offer.kind}.refuse` as TextKey, values), does: offer.kind === 'callToArms' && cost > 0 ? t('offer.callToArms.refuseCosts', { n: cost }) : t(`offer.${offer.kind}.refuseDoes` as TextKey, values) },
  ];
  return (
    <section className="panel event-card" data-testid={`offer-card-${offer.kind}`}>
      <img className="event-picture" src={`${import.meta.env.BASE_URL}art/events/event-diplomacy.webp`} alt="" loading="lazy" />
      <h2>{t(offer.kind === 'request' && governsFromExile(state, offer.from) ? 'offer.request.titleExile' : (`offer.${offer.kind}.title` as TextKey), values)}</h2>
      {answers.map((a) => (
        <div key={String(a.accept)}>
          <button onClick={() => issue({ type: 'diplomacy.answer', country: player, offer: offer.id, accept: a.accept })}>{a.label}</button>
          <p className="muted">{a.does}</p>
        </div>
      ))}
      <p className="muted">{t('offer.until', { date: dayText(offer.untilDay) })}</p>
    </section>
  );
}

/** Events put to the player, as cards with a button per answer, calls to arms, faction and treaty offers, and the menu of decisions. */
export function EventsPanel({ state, land, player, issue, decisionsOpen, onCloseDecisions, stateName }: { state: GameState; land?: LandData; player: string; issue: (c: Command) => CommandResult; decisionsOpen: boolean; onCloseDecisions?: () => void; stateName?: (id: string) => string }) {
  const data: EventsData | undefined = land?.events;
  if (!data) return null;
  const waiting = (state.events?.pending ?? []).filter((p) => p.country === player);
  const offers = (state.diplomacy?.treatyOffers ?? []).filter((o) => o.to === player);
  const guaranteeOffers = (state.diplomacy?.guaranteeOffers ?? []).filter((o) => o.to === player);
  const peaceOffers = (state.diplomacy?.peaceOffers ?? []).filter((o) => o.to === player);
  const asks = (state.diplomacy?.offers ?? []).filter((o) => o.to === player);
  if (waiting.length === 0 && offers.length === 0 && asks.length === 0 && peaceOffers.length === 0 && guaranteeOffers.length === 0 && !decisionsOpen) return null;
  const countryName = (id: string) => nameOf(state, id);
  const names: Names = { country: countryName, state: stateName ?? ((id) => id), treatyDays: land?.politicsRules?.treaty?.days, conditions: { ...RULES.agendas?.conditions, ...data.conditions } };
  // Decisions only for this country, its government and its time are listed; the rest would only clutter.
  const open = data.decisions.filter((d) => {
    if (d.countries && !d.countries.includes(player)) return false;
    if (d.ideology && !d.ideology.includes(state.politics[player]?.ideology ?? '')) return false;
    if (d.once && state.events?.decisions[`${player}|${d.id}`] !== undefined) return false;
    return true;
  });
  return (
    <div className="events" data-testid="events">
      {waiting.map((w) => {
        const rule = eventRuleOf(land, w);
        if (!rule) return null;
        // The question put to an aggressor before an event has one set of text for all of them.
        const asked = rule.asks ? data.events.find((e) => e.id === rule.asks) : undefined;
        const k = asked ? 'first' : eventKey(w.event);
        const values = { from: countryName(w.from ?? ''), list: (w.states ?? []).map(names.state).join(', '), target: countryName(asked?.country ?? ''), matter: asked ? et(`event.${asked.id}.title`) : '' };
        return (
          <section key={w.event} className="panel event-card" data-testid={`event-${w.event}`}>
            <img className="event-picture" src={eventPictureUrl(asked?.id ?? w.event)} alt="" loading="lazy" />
            <h2>{et(`event.${k}.title`, values)}</h2>
            <p>{et(`event.${k}.text`, values)}</p>
            {rule.options.map((o, i) => {
              const effects = o.effects.map((e) => describeWorldEffect(e, player, names));
              if (i === 0 && asked) effects.unshift(et('effect.w.asks', values));
              if (i === 0 && w.from) effects.unshift(et('effect.w.transferStates', { list: values.list, to: values.from }));
              const why = [...(effects.length > 0 ? effects : [et('effect.w.nothing')]), ...(i === rule.historical && !w.from ? [t('events.historical')] : [])].join('\n');
              return (
                <button key={o.id} title={why} onClick={() => issue({ type: 'event.answer', country: player, event: w.event, option: i })}>
                  {et(`event.${k}.${o.id}`, values)}
                </button>
              );
            })}
            <p className="muted">{t('events.answerBy', { days: data.answerDays })}</p>
          </section>
        );
      })}
      {asks.map((o) => <OfferCard key={`offer-${o.id}`} state={state} rules={land?.politicsRules} player={player} offer={o} issue={issue} />)}
      {offers.map((o) => (
        <section key={`treaty-${o.from}`} className="panel event-card" data-testid={`treaty-${o.from}`}>
          <img className="event-picture" src={`${import.meta.env.BASE_URL}art/events/event-diplomacy.webp`} alt="" loading="lazy" />
          <h2>{et('treaty.title')}</h2>
          <p>{et('treaty.offered', { from: countryName(o.from) })}</p>
          <button onClick={() => issue({ type: 'treaty.answer', country: player, from: o.from, accept: true })}>{et('treaty.accept')}</button>
          <button onClick={() => issue({ type: 'treaty.answer', country: player, from: o.from, accept: false })}>{et('treaty.refuse')}</button>
          <p className="muted">{t('offer.treaty.does', { years: Math.round((o.days ?? land?.politicsRules?.treaty?.days ?? 1825) / 365), date: dayText(o.untilDay) })}{breaking(land?.politicsRules)}</p>
        </section>
      ))}
      {guaranteeOffers.map((o) => (
        <section key={`guarantee-${o.from}`} className="panel event-card" data-testid={`guarantee-offer-${o.from}`}>
          <img className="event-picture" src={`${import.meta.env.BASE_URL}art/events/event-diplomacy.webp`} alt="" loading="lazy" />
          <h2>{et('guarantee.title', { from: countryName(o.from) })}</h2>
          <p>{et('guarantee.text', { from: countryName(o.from) })}</p>
          <button onClick={() => issue({ type: 'treaty.answerGuarantee', country: player, from: o.from, accept: true })}>{et('guarantee.accept')}</button>
          <button onClick={() => issue({ type: 'treaty.answerGuarantee', country: player, from: o.from, accept: false })}>{et('guarantee.refuse')}</button>
          <p className="muted">{et('guarantee.does', { from: countryName(o.from), date: dayText(o.untilDay) })}</p>
        </section>
      ))}
      {peaceOffers.map((o) => (
        <section key={`peace-${o.from}`} className="panel event-card" data-testid={`peace-offer-${o.from}`}>
          <img className="event-picture" src={`${import.meta.env.BASE_URL}art/events/event-peace.webp`} alt="" loading="lazy" />
          <h2>{pt('offer.title')}</h2>
          <p>{pt('offer.text', { from: countryName(o.from) })}</p>
          <button onClick={() => issue({ type: 'relations.answerPeace', country: player, from: o.from, accept: true })}>{pt('offer.accept')}</button>
          <button onClick={() => issue({ type: 'relations.answerPeace', country: player, from: o.from, accept: false })}>{pt('offer.refuse')}</button>
        </section>
      ))}
      {decisionsOpen && (
        <section className="panel decisions-panel" data-testid="decisions">
          <div className="decisions-head">
            <h2>{t('decisions.title')}</h2>
            {onCloseDecisions && <CloseButton onClose={onCloseDecisions} testid="decisions-close" />}
          </div>
          <p className="muted">{t('decisions.mandate', { n: Math.floor((state.countries[player]?.mandateMilli ?? 0) / 1000) })}</p>
          {DECISION_GROUPS.map((group) => {
            const list = open.filter((d) => decisionGroup(d) === group);
            if (list.length === 0) return null;
            return (
              <details key={group} className="decision-group" open data-testid={`decision-group-${group}`}>
                <summary><span className="decision-group-name">{t(`decisions.group.${group}` as TextKey)}</span><small>{list.length}</small></summary>
                <div className="decision-list">
                  {list.map((d) => {
                    const raw = decisionCheck(state, land, player, d.id);
                    const check = { ok: raw.ok, reason: raw.ok ? '' : plainReason(raw.reason, 'decision.take') };
                    const effects = d.effects.map((e) => describeWorldEffect(e, player, names)).join('\n');
                    const last = state.events?.decisions[`${player}|${d.id}`];
                    const left = last !== undefined && d.cooldownDays > 0 ? last + d.cooldownDays * 24 - state.hour : 0;
                    return (
                      <div key={d.id} className={`decision${check.ok ? '' : ' blocked'}`} title={check.ok ? effects : `${check.reason}\n${effects}`}>
                        <img className="decision-icon" src={decisionPictureUrl(d.id)} alt="" loading="lazy" />
                        <div className="decision-body">
                          <div className="decision-top">
                            <strong>{et(`decision.${d.id}.title`)}</strong>
                            <button disabled={!check.ok} title={tipFor(check.reason, effects)} onClick={() => issue({ type: 'decision.take', country: player, decision: d.id })}>
                              <span className="mandate-mark" aria-hidden="true">◆</span> {d.costMilli / 1000}
                            </button>
                          </div>
                          <p className="muted">{et(`decision.${d.id}.text`)}</p>
                          {left > 0 && (
                            <div className="decision-cooldown" title={t('decisions.cooldownWhy', { days: d.cooldownDays })}>
                              <span className="bar"><span style={{ width: `${Math.min(100, (left * 100) / (d.cooldownDays * 24))}%` }} /></span>
                              <small>{t('decisions.again', { days: Math.ceil(left / 24) })}</small>
                            </div>
                          )}
                          {!check.ok && left <= 0 && <p className="decision-why">{check.reason}</p>}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </details>
            );
          })}
        </section>
      )}
    </div>
  );
}
