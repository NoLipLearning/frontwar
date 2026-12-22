import { useState } from 'react';
import {
  MILLI,
  dateFromHour,
  formatDate,
  areAllied,
  autonomyBand,
  autonomyOf,
  autonomyTarget,
  demandableStates,
  expeditionLimits,
  isAtWar,
  isBackingRising,
  isImproving,
  lendableUnits,
  opinionOf,
  overlordOf,
  shareAnEnemy,
  type Breakdown,
  type Command,
  type CommandResult,
  type GameState,
  type LandData,
  type PoliticsRules,
} from '../sim';
import { locale } from './lang/language';
import { dpt } from './lang/diplomacy.en';
import { t } from './lang/en';
import { askConfirm } from './confirm';
import { pt } from './lang/peace.en';

/**
 * Diplomacy in depth on the Diplomacy screen (src/sim/relations.ts): opinion both ways with its
 * causes, improving relations, demanding land, offering white peace, backing a rising, lending
 * an expeditionary force, and an overlord's hold on its subjects.
 */

const points = (milli: number) => {
  const n = Math.round(milli / MILLI);
  return n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0';
};
const num = (milli: number) => (milli / MILLI).toLocaleString(locale(), { maximumFractionDigits: 2 });
const pct = (milli: number) => (milli / 10).toLocaleString(locale(), { maximumFractionDigits: 1 });

/** The causes of an opinion, one per line, for a hover card. */
export function opinionWhy(b: Breakdown, name: (key: string, detail?: string) => string = (k, d) => dpt(k, { detail: d ?? '' })): string {
  if (b.parts.length === 0) return `${dpt('opinion.why')}\n${dpt('opinion.none')}`;
  return [dpt('opinion.why'), ...b.parts.map((p) => `${points(p.milli)}  ${name(p.key, p.detail)}`)].join('\n');
}

interface Props {
  state: GameState;
  player: string;
  other: string;
  land?: LandData;
  rules: PoliticsRules;
  issue: (command: Command) => CommandResult;
  check: (command: Command) => CommandResult;
  name: (id: string) => string;
  stateName: (id: string) => string;
  ideologyName: (id: string) => string;
}

export function DiplomacyDepth({ state, player, other, land, rules, issue, check, name, stateName, ideologyName }: Props) {
  const r = rules.relations;
  const [demand, setDemand] = useState<string[]>([]);
  const [lend, setLend] = useState(1);
  if (!r) return null;
  const Button = ({ command, label, why, danger, testId }: { command: Command; label: string; why?: string; danger?: boolean; testId?: string }) => {
    const result = check(command);
    return (
      <button className={`dip-action${danger ? ' danger' : ''}`} disabled={!result.ok} title={[why, result.ok ? '' : result.reason].filter(Boolean).join('\n')} data-testid={testId} onClick={() => (command.type === 'relations.offerPeace' ? askConfirm(pt('offer.confirm', { name: name(command.target) }), () => issue(command), pt('offer.yes')) : issue(command))}>
        <span>{label}</span>
        <span className={`dip-mark ${result.ok ? 'good' : 'bad'}`} aria-hidden="true">{result.ok ? '\u2714' : '\u2716'}</span>
      </button>
    );
  };
  const causeName = (key: string, detail?: string) => dpt(key, { detail: key === 'opinion.cause.ideology' && detail ? ideologyName(detail) : detail ?? '' });
  const theirs = opinionOf(state, r, other, player, rules.ai, land);
  const ours = opinionOf(state, r, player, other, rules.ai, land);
  const war = isAtWar(state, player, other);
  const improving = isImproving(state, player, other);
  const backing = isBackingRising(state, player, other);
  const offered = state.diplomacy.peaceOffers?.some((o) => o.from === player && o.to === other);
  const refusal = [...state.diplomacy.events].reverse().find((e) => e.kind === 'peaceRefused' && e.a === other && e.b === player);
  const choices = land && !war ? demandableStates(state, land, player, other) : [];
  const picked = demand.filter((s) => choices.includes(s));
  const lentHere = Object.values(state.units).filter((u) => u.volunteerOf === player && u.expedition && u.owner === other).length;
  const canLend = areAllied(state, player, other) && shareAnEnemy(state, player, other);
  const free = canLend ? lendableUnits(state, player) : [];
  const { lent, limit } = expeditionLimits(state, r, player);
  const subjectOfMine = overlordOf(state, other) === player;
  const mineOverlord = overlordOf(state, player) === other;
  const subject = subjectOfMine ? other : mineOverlord ? player : '';

  return (
    <div className="diplomacy-depth" data-testid="diplomacy-depth">
      <p className="chips" aria-label={dpt('opinion.title')}>
        <span className={`chip ${theirs.totalMilli < 0 ? 'bad' : theirs.totalMilli > 0 ? 'good' : 'muted'}`} title={`${opinionWhy(theirs, causeName)}\n\n${dpt('opinion.weigh')}`} data-testid="opinion-theirs">
          {dpt('opinion.theirs', { name: name(other), n: points(theirs.totalMilli) })}
        </span>
        <span className={`chip ${ours.totalMilli < 0 ? 'bad' : ours.totalMilli > 0 ? 'good' : 'muted'}`} title={opinionWhy(ours, causeName)} data-testid="opinion-ours">
          {dpt('opinion.ours', { name: name(other), n: points(ours.totalMilli) })}
        </span>
      </p>
      <div className="build">
        {!war && (
          <Button
            command={{ type: 'relations.improve', country: player, target: other, on: !improving }}
            label={improving ? dpt('improve.stop') : dpt('improve.start', { cost: num(r.improve.dailyCostMilli) })}
            why={dpt('improve.why', { cost: num(r.improve.dailyCostMilli), gain: num(r.improve.dailyGainMilli), max: Math.round(r.memoryMaxMilli / MILLI), n: r.improve.maxAtOnce })}
            testId="improve-relations"
          />
        )}
        {war && !offered && (
          <Button command={{ type: 'relations.offerPeace', country: player, target: other }} label={dpt('peace.offer')} why={dpt('peace.offerWhy', { days: r.peace.minWarDays })} testId="offer-peace" />
        )}
        {state.politics[other] && state.politics[other]!.ideology !== state.politics[player]?.ideology && (
          <Button
            command={{ type: 'rising.back', country: player, target: other, on: !backing }}
            label={backing ? dpt('rising.stop') : dpt('rising.start', { cost: num(r.rising.dailyCostMilli) })}
            why={dpt('rising.why', { pop: pct(r.rising.monthlyPopularityMilli), stab: pct(r.rising.monthlyStabilityMilli), maxStab: pct(land?.peace?.civilWar?.maxStabilityMilli ?? 0), minPop: pct(land?.peace?.civilWar?.minPopularityMilli ?? 0), opinion: points(r.causes.rising) })}
            danger={!backing}
            testId="back-rising"
          />
        )}
      </div>
      {offered && <p className="muted" data-testid="peace-waiting">{dpt('peace.waiting')}</p>}
      {war && !offered && refusal && <p className="bad" data-testid="peace-refused">{pt('offer.refusedOn', { name: name(other), date: formatDate(dateFromHour(refusal.day * 24)).replace(/^\d\d:00, /, '') })}</p>}

      {choices.length > 0 && (
        <details data-testid="demand">
          <summary>{dpt('demand.title')}</summary>
          <p className="muted">{dpt('demand.pick')}</p>
          <ul className="queue">
            {choices.map((s) => (
              <li key={s}>
                <label>
                  <input type="checkbox" checked={picked.includes(s)} onChange={(e) => setDemand(e.target.checked ? [...picked, s] : picked.filter((x) => x !== s))} /> {stateName(s)}
                </label>
              </li>
            ))}
          </ul>
          <Button
            command={{ type: 'relations.demand', country: player, target: other, states: picked }}
            label={dpt('demand.button', { n: picked.length, cost: num(r.demand.costMilli) })}
            why={dpt('demand.why', { alarm: pct(r.demand.alarmMilli), insult: points(r.insults.demand), max: r.demand.maxStates })}
            danger
            testId="demand-land"
          />
        </details>
      )}

      {(canLend || lentHere > 0) && (
        <div data-testid="expedition">
          <h4>{dpt('expedition.title')}</h4>
          {lentHere > 0 && <p>{dpt('expedition.lent', { n: lentHere, name: name(other) })}</p>}
          <div className="build">
            {canLend && (
              <>
                <input type="number" min={1} max={Math.max(1, free.length)} value={lend} aria-label={dpt('expedition.title')} onChange={(e) => setLend(Math.max(1, Math.floor(Number(e.target.value) || 1)))} />
                <Button command={{ type: 'expedition.send', country: player, target: other, units: free.slice(0, lend) }} label={dpt('expedition.send', { n: lend })} why={dpt('expedition.why', { name: name(other), left: Math.max(0, limit - lent) })} testId="lend-formations" />
              </>
            )}
            {lentHere > 0 && <Button command={{ type: 'volunteers.recall', country: player, target: other }} label={dpt('expedition.recall', { n: lentHere })} testId="recall-expedition" />}
          </div>
        </div>
      )}

      {subject && (() => {
        const a = autonomyOf(state, r, subject);
        const band = autonomyBand(r, a);
        const target = autonomyTarget(state, r, subject);
        const why = [dpt('subject.autonomyWhy', { drift: pct(r.autonomy.driftDailyMilli), target: pct(target.totalMilli) }), ...target.parts.map((p) => `+${pct(p.milli)}%  ${dpt(p.key)}`), dpt('subject.free')].join('\n');
        return (
          <div data-testid="subject">
            <h4>{dpt('subject.title')}</h4>
            {mineOverlord && <p>{dpt('subject.ours', { name: name(other) })}</p>}
            <p title={why} data-testid="autonomy">{dpt('subject.autonomy', { n: pct(a), band: dpt(`autonomy.band.${band.id}`) })}</p>
            <p className="muted">{dpt('subject.tribute', { mandate: pct(band.mandateShareMilli), men: pct(band.manpowerWeeklyMilli) })}</p>
            {subjectOfMine && (
              <div className="build">
                <Button command={{ type: 'subject.tighten', country: player, target: other }} label={dpt('subject.tighten', { cost: num(r.autonomy.tightenCostMilli) })} why={dpt('subject.tightenWhy', { n: pct(r.autonomy.tightenMilli), insult: points(r.insults.tightened) })} testId="tighten" />
                <Button command={{ type: 'subject.integrate', country: player, target: other }} label={dpt('subject.integrate', { cost: num(r.autonomy.integrateCostMilli) })} why={dpt('subject.integrateWhy', { n: pct(r.autonomy.integrateBelowMilli) })} testId="integrate" />
                <Button command={{ type: 'subject.release', country: player, target: other }} label={dpt('subject.release')} testId="release" />
              </div>
            )}
          </div>
        );
      })()}
    </div>
  );
}

/** White peace offered to the player, to accept or refuse. */
export function PeaceOffers({ state, player, issue, name }: { state: GameState; player: string; issue: (command: Command) => CommandResult; name: (id: string) => string }) {
  const offers = (state.diplomacy.peaceOffers ?? []).filter((o) => o.to === player);
  if (offers.length === 0) return null;
  return (
    <>
      <h2>{dpt('peace.offers')}</h2>
      <ul className="queue" data-testid="peace-offers">
        {offers.map((o) => (
          <li key={o.from} className="queue-head">
            <span>{dpt('peace.offerLine', { from: name(o.from) })}</span>
            <span>
              <button onClick={() => issue({ type: 'relations.answerPeace', country: player, from: o.from, accept: true })}>{t('diplomacy.accept')}</button>
              <button onClick={() => issue({ type: 'relations.answerPeace', country: player, from: o.from, accept: false })}>{t('diplomacy.decline')}</button>
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}
