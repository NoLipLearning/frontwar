import { locale } from './lang/language';
import { useState } from 'react';
import { st } from './lang/setup.en';
import {
  LAW_GROUPS,
  agendaOf,
  MILLI,
  dateFromHour,
  lawAllowed,
  mandateGainOf,
  recruitableMilli,
  recruitableThousands,
  moraleEffect,
  stabilityOf,
  validateCommand,
  warSupportOf,
  type AdvisorRule,
  type Breakdown,
  type Command,
  type CommandResult,
  type GameState,
  type LawRule,
} from '../sim';
import { en as EN_KEYS, t, type TextKey } from './lang/en';
import { POLITICS_RULES, RULES } from './useGame';
import { Portrait } from './Portrait';
import { ArtIcon } from './Art';
import { conditionBadge, conditionBadgeUrl } from './badges';
import { at } from './lang/agendas.en';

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
  const gain = mandateGainOf(state, rules, player);
  const overlord = p.overlord ? state.countries[p.overlord]?.name ?? p.overlord : '';
  const election = p.ideology === 'democratic' && p.nextElectionDay >= 0 ? dateFromHour(p.nextElectionDay * 24) : null;
  const check = (command: Command) => validateCommand(state, command, RULES);
  const conditions = agendaOf(state, player).conditions;
  return (
    <div data-testid="politics">
      <RenameCountry name={country.name} onRename={(name) => issue({ type: 'country.rename', country: player, name })} />
      <div className="leader-card">
        <Portrait name={p.headOfGovernment || p.headOfState} role="politician" />
        <div className="leader-facts">
          <strong className="leader-name" data-testid="head-of-government">{p.headOfGovernment || t('politics.newGovernment')}</strong>
          <small className="muted">{t('politics.headOfGovernment')}</small>
          {p.headOfState && p.headOfState !== p.headOfGovernment && <span className="leader-second"><Portrait name={p.headOfState} small role="politician" /> {p.headOfState} <small className="muted">{t('politics.headOfState')}</small></span>}
          <span className="chip" title={say(`ideology.${p.ideology}.why`)} data-testid="ideology"><span className="dot" style={{ background: `rgb(${IDEOLOGY_COLOURS[p.ideology]?.join(',')})` }} /> {ideologyName(p.ideology)}</span>
          {p.party && <span className="leader-party">{p.party}</span>}
          {election && <small className="muted">{t('politics.nextElection')}: {`${election.day}.${election.month}.${election.year}`}</small>}
        </div>
      </div>
      {overlord && <p className="hint">{t('politics.overlord', { name: overlord })}</p>}
      <div className="figures two">
        <div className="figure" title={`${t('politics.mandateWhy', { cap: num(rules.mandate.capMilli) })}\n${explain(gain, 'mandate')}`}>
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
        <div className="figure" title={t('politics.recruitableWhy', { share: pct(recruitableMilli(state, rules, player)), people: p.populationThousands.toLocaleString(locale()) })}>
          <ArtIcon id="manpower" big />
          <strong>{recruitableThousands(state, rules, player).toLocaleString(locale())}k</strong>
          <small>{t('politics.recruitable')}</small>
        </div>
      </div>
      <h2 title={t('politics.popularityWhy', { win: pct(rules.popularity.electionWinMilli), takeover: pct(rules.popularity.takeoverMinPopularityMilli), stability: pct(rules.popularity.takeoverMaxStabilityMilli) })}>{t('politics.popularity')}</h2>
      <PopularityBar popularity={p.popularity} />
      <ul className="legend-inline">
        {rules.ideologies.map((i) => (
          <li key={i}><span className="dot" style={{ background: `rgb(${IDEOLOGY_COLOURS[i]!.join(',')})` }} /> {ideologyName(i)} {pct(p.popularity[i] ?? 0)}%</li>
        ))}
      </ul>
      {conditions.length > 0 && (
        <>
          <h2>{at('agenda.conditions')}</h2>
          <div className="chips conditions">
            {conditions.map((c) => (
              <span key={c.id} className="chip" title={[at(`condition.${c.id}`), ...Object.entries(c.modifiers).map(([key, milli]) => at(`modifier.${key}`, { sign: milli! >= 0 ? '+' : '−', n: key === 'dailyMandateMilli' ? Math.abs(milli!) / 1000 : Math.abs(milli!) / 10 }))].join('\n')}><img className="condition-badge small" src={conditionBadgeUrl(conditionBadge(c.id, c.modifiers))} alt="" aria-hidden="true" />{at(`condition.${c.id}`)}</span>
            ))}
          </div>
        </>
      )}

      <h2 title={t('politics.lawCost', { cost: num(rules.lawChangeCostMilli) })}>{t('politics.laws')}</h2>
      {LAW_GROUPS.map((group) => (
        <div key={group} className="law-group">
          <h3>{say(`lawGroup.${group}`)}</h3>
          <div className="law-options">
            {rules.laws[group].map((law) => {
              const current = p.laws[group] === law.id;
              const result = current ? { ok: true as const } : check({ type: 'politics.setLaw', country: player, group, law: law.id });
              const allowed = lawAllowed(state, rules, player, law);
              const why = [lawEffects(law), !allowed.ok ? allowed.reason : !result.ok ? result.reason : current ? '' : t('politics.lawCost', { cost: num(rules.lawChangeCostMilli) })].filter(Boolean).join('\n');
              return (
                <button
                  key={law.id}
                  className={current ? 'active' : ''}
                  disabled={!current && !result.ok}
                  aria-pressed={current}
                  title={why}
                  data-testid={`law-${law.id}`}
                  onClick={() => !current && issue({ type: 'politics.setLaw', country: player, group, law: law.id })}
                >
                  {lawName(law.id)}
                </button>
              );
            })}
          </div>
        </div>
      ))}

      <h2 title={t('politics.advisorsWhy', { max: rules.maxAdvisors })}>{t('politics.advisors')}</h2>
      {p.advisors.length === 0 && <p className="muted">{t('politics.noAdvisors')}</p>}
      <ul className="queue">
        {p.advisors.map((id) => (
          <li key={id} className="queue-head" title={advisorEffects(rules.advisors.find((a) => a.id === id)!)}>
            <span>{advisorName(id)}</span>
            <button onClick={() => issue({ type: 'politics.dismissAdvisor', country: player, advisor: id })}>{t('politics.dismiss')}</button>
          </li>
        ))}
      </ul>
      <ul className="queue">
        {rules.advisors.filter((a) => !p.advisors.includes(a.id)).map((a) => {
          const result = check({ type: 'politics.hireAdvisor', country: player, advisor: a.id });
          return (
            <li key={a.id} className="queue-head" title={advisorEffects(a)}>
              <span>
                {advisorName(a.id)}
                <small className="muted"> {advisorEffects(a)}</small>
              </span>
              <button disabled={!result.ok} title={result.ok ? '' : result.reason} data-testid={`hire-${a.id}`} onClick={() => issue({ type: 'politics.hireAdvisor', country: player, advisor: a.id })}>
                {t('politics.hire', { cost: num(a.costMilli) })}
              </button>
            </li>
          );
        })}
      </ul>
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
      <button className="primary" type="submit" disabled={draft.trim() === '' || draft.trim() === name} data-testid="rename-save">{st('rename.save')}</button>
      <button type="button" onClick={() => setDraft(null)}>{st('rename.cancel')}</button>
      {problem && <span className="bad">{problem}</span>}
    </form>
  );
}
