import { locale } from './lang/language';
import { useState } from 'react';
import { st } from './lang/setup.en';
import {
  LAW_GROUPS,
  agendaOf,
  factionOf,
  goalOf,
  MILLI,
  dateFromHour,
  lawAllowed,
  mandateFlow,
  recruitableMilli,
  moraleEffect,
  stabilityOf,
  warSupportOf,
  type AdvisorRule,
  type Breakdown,
  type Command,
  type CommandResult,
  type GameState,
  type LawRule,
} from '../sim';
import { en as EN_KEYS, t, type TextKey } from './lang/en';
import { POLITICS_RULES, RULES, INTEL_RULES } from './useGame';
import { mandateText } from './flowText';
import { Portrait } from './Portrait';
import { ArtIcon } from './Art';
import { Brief3Icon } from './Brief3Icon';
import { conditionPictureUrl, goalPictureUrl } from './badges';
import { at } from './lang/agendas.en';
import { askConfirm } from './confirm';
import { checkOrder, plainReason } from './refusals';
import { wt } from './lang/war.en';
import { countryName } from './names';
import { overlordName } from './peaceNews';

/** Colours of the four ideologies, used in the support bar and the Ideology map mode. */
export const IDEOLOGY_COLOURS: Record<string, [number, number, number]> = {
  democratic: [74, 134, 197],
  fascist: [128, 92, 58],
  communist: [184, 50, 42],
  authoritarian: [111, 125, 90],
};

const pct = (milli: number) => (milli / 10).toLocaleString(locale(), { maximumFractionDigits: 1 });
const num = (milli: number) => (milli / MILLI).toLocaleString(locale(), { maximumFractionDigits: 1 });
const say = (key: string, values: Record<string, string | number> = {}) => (key in EN_KEYS ? t(key as TextKey, values) : key);

export const ideologyName = (id: string) => say(`ideology.${id}`);
export const lawName = (id: string) => say(`law.${id}`);
export const advisorName = (id: string) => say(`advisor.${id}`);

/** A number's causes, one per line, for a tooltip. `scale` turns thousandths into what is shown. */
export function explain(b: Breakdown, unit: 'percent' | 'mandate'): string {
  return b.parts
    .map((p) => {
      const name = p.key === 'law' ? say('cause.law', { name: lawName(p.detail ?? '') }) : p.key === 'advisor' ? say('cause.advisor', { name: advisorName(p.detail ?? '') }) : say(`cause.${p.key}`);
      const value = unit === 'percent' ? `${p.milli >= 0 && p.key !== 'base' ? '+' : ''}${pct(p.milli)}%` : `${p.milli >= 0 && p.key !== 'base' ? '+' : ''}${num(p.milli)}`;
      return `${name}: ${value}`;
    })
    .join('\n');
}

export function lawEffects(law: LawRule): string {
  const out: string[] = [];
  if (law.recruitableMilli !== undefined) out.push(t('lawEffect.recruitable', { n: pct(law.recruitableMilli) }));
  if (law.civilianNeedsMilli !== undefined) out.push(t('lawEffect.civilian', { n: pct(law.civilianNeedsMilli) }));
  if (law.conversionCostMilli) out.push(t('lawEffect.conversion', { n: `${law.conversionCostMilli > 0 ? '+' : ''}${pct(law.conversionCostMilli)}` }));
  if (law.constructionMilli) out.push(t('lawEffect.construction', { n: `${law.constructionMilli > 0 ? '+' : ''}${pct(law.constructionMilli)}` }));
  if (law.outputMilli) out.push(t('lawEffect.output', { n: `${law.outputMilli > 0 ? '+' : ''}${pct(law.outputMilli)}` }));
  if (law.exportMilli !== undefined) out.push(t('lawEffect.export', { n: pct(law.exportMilli) }));
  if (law.stabilityMilli) out.push(t('lawEffect.stability', { n: `${law.stabilityMilli > 0 ? '+' : ''}${pct(law.stabilityMilli)}` }));
  return out.join('. ');
}

export function advisorEffects(a: AdvisorRule): string {
  const out: string[] = [];
  if (a.mandateDailyMilli) out.push(t('advisorEffect.mandate', { n: num(a.mandateDailyMilli) }));
  if (a.stabilityMilli) out.push(t('advisorEffect.stability', { n: pct(a.stabilityMilli) }));
  if (a.warSupportMilli) out.push(t('advisorEffect.warSupport', { n: pct(a.warSupportMilli) }));
  if (a.constructionMilli) out.push(t('advisorEffect.construction', { n: pct(a.constructionMilli) }));
  if (a.justifyDaysMilli) out.push(t('advisorEffect.justify', { n: pct(-a.justifyDaysMilli) }));
  if (a.promote) out.push(t('advisorEffect.promote', { ideology: ideologyName(a.promote), n: pct(POLITICS_RULES.popularity.promoteMonthlyMilli) }));
  return out.join('. ');
}

/** A stacked bar of support for each ideology. */
export function PopularityBar({ popularity }: { popularity: Record<string, number> }) {
  return (
    <div className="popularity" role="img" aria-label={POLITICS_RULES.ideologies.map((i) => `${ideologyName(i)} ${pct(popularity[i] ?? 0)}%`).join(', ')}>
      {POLITICS_RULES.ideologies.map((i) => (
        <span key={i} style={{ width: `${(popularity[i] ?? 0) / 10}%`, background: `rgb(${IDEOLOGY_COLOURS[i]!.join(',')})` }} title={`${ideologyName(i)} ${pct(popularity[i] ?? 0)}%`} />
      ))}
    </div>
  );
}

interface Props {
  state: GameState;
  player: string;
  issue: (command: Command) => CommandResult;
}

const signedPct = (milli: number) => `${milli > 0 ? '+' : ''}${Math.trunc(milli / 10)}%`;

/** The player's government: who rules, support, Mandate, stability, laws and advisors. */
export function PoliticsPanel({ state, player, issue }: Props) {
  const p = state.politics[player];
  const country = state.countries[player];
  if (!p || !country) return null;
  const rules = POLITICS_RULES;
  const stability = stabilityOf(state, rules, player);
  const warSupport = warSupportOf(state, rules, player);
  const gain = mandateFlow(state, rules, INTEL_RULES, player);
  const overlord = overlordName(state, player);
  const election = p.ideology === 'democratic' && p.nextElectionDay >= 0 ? dateFromHour(p.nextElectionDay * 24) : null;
  const check = (command: Command) => checkOrder(state, command, RULES);
  const conditions = agendaOf(state, player).conditions;
  const [open, setOpen] = useState<string>('');
  const agenda = agendaOf(state, player);
  const goal = agenda.current && RULES.agendas ? goalOf(RULES.agendas, player, agenda.current) : undefined;
  const faction = factionOf(state, player);
  const go = (screen: string) => window.dispatchEvent(new CustomEvent('frontwar:screen', { detail: screen }));
  const lawIcon: Record<string, string> = { conscription: 'manpower', economy: 'arsenal', trade: 'convoys' };
  const advisorIcon: Record<string, string> = { party_organiser: 'mandate', interior_minister: 'stability', war_minister: 'warSupport', planning_minister: 'workshop', foreign_minister: 'alarm' };
  const pie = (() => {
    let at = 0;
    const stops = rules.ideologies.map((i) => {
      const from = at;
      at += (p.popularity[i] ?? 0) / 10;
      return `rgb(${IDEOLOGY_COLOURS[i]!.join(',')}) ${from}% ${at}%`;
    });
    return `conic-gradient(${stops.join(', ')})`;
  })();
  const ruler = p.headOfGovernment || p.headOfState;
  return (
    <div data-testid="politics" className="gov">
      <RenameCountry name={countryName(state, player)} onRename={(name) => issue({ type: 'country.rename', country: player, name })} />
      <div className="gov-top">
        <div className="gov-leader">
          <Portrait name={ruler} />
          <strong className="gov-plate" data-testid="head-of-government" title={t('politics.headOfGovernment')}>{p.headOfGovernment || t('politics.newGovernment')}</strong>
          {p.headOfState && p.headOfState !== p.headOfGovernment && <small className="muted gov-second" title={t('politics.headOfState')}>{p.headOfState}</small>}
        </div>
        <div className="gov-side">
          <button className="gov-agenda" data-testid="gov-agenda" title={t('gov.agendaWhy')} onClick={() => go('agenda')}>
            {goal ? <img className="gov-goal" src={goalPictureUrl(goal)} alt="" aria-hidden="true" /> : <span className="gov-goal empty">?</span>}
            <span className="gov-agenda-text">
              <strong>{goal ? at(`goal.${goal.id}`) : t('gov.pickGoal')}</strong>
              {goal && <span className="bar" title={t('gov.goalDays', { done: agenda.daysDone, days: goal.days })}><span style={{ width: `${Math.min(100, (agenda.daysDone * 100) / Math.max(1, goal.days))}%` }} /></span>}
            </span>
          </button>
          <h3 className="gov-sub">{at('agenda.conditions')}</h3>
          <div className="gov-conditions" data-testid="gov-conditions">
            {conditions.length === 0 && <small className="muted">{t('gov.noConditions')}</small>}
            {conditions.map((c) => (
              <img key={c.id} className="condition-badge" src={conditionPictureUrl(c.id, c.modifiers)} alt={at(`condition.${c.id}`)} title={[at(`condition.${c.id}`), ...Object.entries(c.modifiers).map(([key, milli]) => at(`modifier.${key}`, { sign: milli! >= 0 ? '+' : '\u2212', n: key === 'dailyMandateMilli' ? Math.abs(milli!) / 1000 : Math.abs(milli!) / 10 }))].join('\n')} />
            ))}
          </div>
          <button className="gov-faction" data-testid="gov-faction" title={t('gov.factionWhy')} onClick={() => go('diplomacy')}>{faction ? faction.name : t('gov.foundFaction')}</button>
        </div>
      </div>
      {overlord && <p className="hint">{t('politics.overlord', { name: overlord })}</p>}
      <div className="gov-ideology">
        <div className="gov-ideo-box" title={say(`ideology.${p.ideology}.why`)}>
          <span className="gov-ideo-mark" style={{ background: `rgb(${IDEOLOGY_COLOURS[p.ideology]?.join(',')})` }} />
          <span>
            <strong data-testid="ideology"><Brief3Icon id={`ideology-${p.ideology}`} /> {ideologyName(p.ideology)}</strong>
            {p.party && <small className="leader-party">{p.party}</small>}
            <small className="muted">{election ? `${t('politics.nextElection')}: ${election.day}.${election.month}.${election.year}` : t('gov.noElections')}</small>
          </span>
        </div>
        <div className="gov-pie" style={{ background: pie }} role="img" aria-label={rules.ideologies.map((i) => `${ideologyName(i)} ${pct(p.popularity[i] ?? 0)}%`).join(', ')} title={t('politics.popularityWhy', { win: pct(rules.popularity.electionWinMilli), takeover: pct(rules.popularity.takeoverMinPopularityMilli), stability: pct(rules.popularity.takeoverMaxStabilityMilli) })} />
        <ul className="gov-parties">
          {rules.ideologies.slice().sort((a, b) => (p.popularity[b] ?? 0) - (p.popularity[a] ?? 0) || a.localeCompare(b)).map((i) => (
            <li key={i} className={i === p.ideology ? 'ruling' : ''}><span className="dot" style={{ background: `rgb(${IDEOLOGY_COLOURS[i]!.join(',')})` }} /> {ideologyName(i)} <b>{pct(p.popularity[i] ?? 0)}%</b></li>
          ))}
        </ul>
      </div>
      <div className="gov-pills">
        <button onClick={() => go('war')} title={t('gov.occupiedWhy')}>{t('gov.occupied')}</button>
        <button onClick={() => go('war')} title={t('gov.exilesWhy')}>{t('gov.exiles')}</button>
        <button onClick={() => go('diplomacy')} title={t('gov.subjectsWhy')}>{t('gov.subjects')}</button>
      </div>
      <div className="figures two">
        <div className="figure" title={`${t('politics.mandateWhy', { cap: num(rules.mandate.capMilli) })}\n${mandateText(state, gain.parts)}`}>
          <ArtIcon id="mandate" big />
          <strong data-testid="mandate">{num(country.mandateMilli)} <span className={gain.totalMilli >= 0 ? 'good' : 'bad'}>{gain.totalMilli >= 0 ? '+' : ''}{num(gain.totalMilli)}</span></strong>
          <small>{t('politics.mandate')}</small>
        </div>
        <div className={`figure${stability.totalMilli < 400 ? ' bad' : ''}`} title={`${t('politics.stabilityWhy')}\n${explain(stability, 'percent')}${rules.effects?.stability ? `\n${t('politics.stabilityEffects', { output: signedPct(moraleEffect(rules.effects.stability, stability.totalMilli, 'outputMilli')) })}` : ''}`}>
          <ArtIcon id="stability" big />
          <strong data-testid="stability">{pct(stability.totalMilli)}%</strong>
          <div className="bar"><div style={{ width: `${stability.totalMilli / 10}%` }} /></div>
          <small>{t('politics.stability')}</small>
        </div>
        <div className="figure" title={`${t('politics.warSupportWhy')}\n${explain(warSupport, 'percent')}${rules.effects?.warSupport ? `\n${t('politics.warSupportEffects', { recovery: signedPct(moraleEffect(rules.effects.warSupport, warSupport.totalMilli, 'orgRecoveryMilli')), command: signedPct(moraleEffect(rules.effects.warSupport, warSupport.totalMilli, 'commandMilli')) })}` : ''}`}>
          <ArtIcon id="warSupport" big />
          <strong data-testid="war-support">{pct(warSupport.totalMilli)}%</strong>
          <div className="bar"><div style={{ width: `${warSupport.totalMilli / 10}%` }} /></div>
          <small>{t('politics.warSupport')}</small>
        </div>
        <div className="figure" title={t('politics.recruitableWhy', { share: pct(recruitableMilli(state, rules, player) || (RULES.population?.recruitableMilli ?? 0)), ready: country.manpower.toLocaleString(locale()) })}>
          <ArtIcon id="manpower" big />
          <strong data-testid="recruitable">{country.recruitable.toLocaleString(locale())}</strong>
          <small>{t('politics.recruitable')}</small>
        </div>
      </div>

      <h2 className="gov-band" title={t('politics.lawCost', { cost: num(rules.lawChangeCostMilli) })}>{t('gov.lawsBand')}</h2>
      <div className="gov-slots">
        {LAW_GROUPS.map((group) => {
          const law = p.laws[group] ?? '';
          return (
            <button key={group} className={`gov-slot round${open === `law:${group}` ? ' active' : ''}`} data-testid={`law-slot-${group}`} title={`${say(`lawGroup.${group}`)}: ${lawName(law)}\n${lawEffects(rules.laws[group].find((l) => l.id === law) ?? rules.laws[group][0]!)}`} onClick={() => setOpen(open === `law:${group}` ? '' : `law:${group}`)}>
              <Brief3Icon id={`law-${group}-${law}`} big fallback={<ArtIcon id={lawIcon[group] ?? 'mandate'} big />} />
              <small>{lawName(law)}</small>
            </button>
          );
        })}
      </div>
      {LAW_GROUPS.filter((group) => open === `law:${group}`).map((group) => (
        <div key={group} className="gov-pick law-group" data-testid="law-picker">
          <h3>{say(`lawGroup.${group}`)}</h3>
          {rules.laws[group].map((law) => {
            const current = p.laws[group] === law.id;
            const result = current ? { ok: true as const } : check({ type: 'politics.setLaw', country: player, group, law: law.id });
            const allowed = lawAllowed(state, rules, player, law);
            const why = !allowed.ok ? plainReason(allowed.reason, 'politics.setLaw') : !result.ok ? result.reason : '';
            return (
              <button key={law.id} className={`gov-option${current ? ' active' : ''}`} disabled={!current && !result.ok} aria-pressed={current} title={[lawEffects(law), why].filter(Boolean).join('\n')} data-testid={`law-${law.id}`}
                onClick={() => { if (!current) { issue({ type: 'politics.setLaw', country: player, group, law: law.id }); setOpen(''); } }}>
                <span><strong>{lawName(law.id)}</strong><small className="muted">{lawEffects(law)}</small></span>
                <span className="gov-cost">{current ? '\u2714' : num(rules.lawChangeCostMilli)}</span>
              </button>
            );
          })}
        </div>
      ))}

      <h2 className="gov-band" title={t('politics.advisorsWhy', { max: rules.maxAdvisors })}>{t('gov.advisorsBand')}</h2>
      <div className="gov-slots">
        {Array.from({ length: Math.max(rules.maxAdvisors, p.advisors.length) }, (_, i) => p.advisors[i] ?? '').map((id, i) => id ? (
          <div key={id} className="gov-slot card" title={advisorEffects(rules.advisors.find((a) => a.id === id)!)}>
            <Portrait name={advisorName(id)} small role="politician" />
            {advisorIcon[id] && <span className="gov-card-icon"><Brief3Icon id={`advisor-${id}`} fallback={<ArtIcon id={advisorIcon[id]!} />} /></span>}
            <small>{advisorName(id)}</small>
            <button className="link" onClick={() => askConfirm(t('confirm.dismiss', { name: advisorName(id), n: Math.round((rules.advisors.find((a) => a.id === id)?.costMilli ?? 0) / 1000) }), () => issue({ type: 'politics.dismissAdvisor', country: player, advisor: id }), t('politics.dismiss'))}>{t('politics.dismiss')}</button>
          </div>
        ) : (
          <button key={`free${i}`} className={`gov-slot card empty${open === 'advisor' ? ' active' : ''}`} data-testid="advisor-slot" title={t('gov.hireWhy')} onClick={() => setOpen(open === 'advisor' ? '' : 'advisor')}>
            <span className="gov-plus">+</span>
            <small>{t('gov.emptySeat')}</small>
          </button>
        ))}
      </div>
      {open === 'advisor' && (
        <div className="gov-pick" data-testid="advisor-picker">
          {rules.advisors.filter((a) => !p.advisors.includes(a.id)).map((a) => {
            const result = check({ type: 'politics.hireAdvisor', country: player, advisor: a.id });
            return (
              <button key={a.id} className="gov-option with-face" disabled={!result.ok} title={[advisorEffects(a), result.ok ? '' : result.reason].filter(Boolean).join('\n')} data-testid={`hire-${a.id}`}
                onClick={() => { issue({ type: 'politics.hireAdvisor', country: player, advisor: a.id }); setOpen(''); }}>
                <Portrait name={advisorName(a.id)} small role="politician" /><Brief3Icon id={`advisor-${a.id}`} />
                <span><strong>{advisorName(a.id)}</strong><small className="muted">{advisorEffects(a)}</small></span>
                <span className="gov-cost"><ArtIcon id="mandate" /> {num(a.costMilli)}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** The country's name with a button to give it another (the `country.rename` order). */
function RenameCountry({ name, onRename }: { name: string; onRename: (name: string) => CommandResult }) {
  const [draft, setDraft] = useState<string | null>(null);
  const [problem, setProblem] = useState('');
  if (draft === null) {
    return (
      <div className="rename-row">
        <strong className="rename-name" data-testid="country-name">{name}</strong>
        <button className="link" title={st('rename.why')} data-testid="rename-open" onClick={() => { setDraft(name); setProblem(''); }}>{st('rename.button')}</button>
      </div>
    );
  }
  const send = () => {
    const result = onRename(draft.trim());
    if (result.ok) setDraft(null);
    else setProblem(result.reason);
  };
  return (
    <form className="rename-row" onSubmit={(e) => { e.preventDefault(); send(); }}>
      <input autoFocus value={draft} maxLength={60} aria-label={st('rename.label')} data-testid="rename-input" onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') setDraft(null); }} />
      <button className="primary" type="submit" disabled={draft.trim() === '' || draft.trim() === name} title={draft.trim() === '' ? wt('why.nameEmpty') : draft.trim() === name ? wt('why.nameSame') : ''} data-testid="rename-save">{st('rename.save')}</button>
      <button type="button" onClick={() => setDraft(null)}>{st('rename.cancel')}</button>
      {problem && <span className="bad">{problem}</span>}
    </form>
  );
}
