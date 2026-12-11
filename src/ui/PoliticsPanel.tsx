import { locale } from './lang/language';
import {
  LAW_GROUPS,
  MILLI,
  dateFromHour,
  lawAllowed,
  mandateGainOf,
  recruitableMilli,
  recruitableThousands,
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
  return (
    <div data-testid="politics">
      <table className="ledger plain">
        <tbody>
          <tr title={say(`ideology.${p.ideology}.why`)}>
            <th>{t('politics.government')}</th>
            <td data-testid="ideology"><span className="dot" style={{ background: `rgb(${IDEOLOGY_COLOURS[p.ideology]?.join(',')})` }} /> {ideologyName(p.ideology)}</td>
          </tr>
          <tr>
            <th>{t('politics.headOfState')}</th>
            <td>{p.headOfState && <Portrait name={p.headOfState} small />} {p.headOfState || '—'}</td>
          </tr>
          <tr>
            <th>{t('politics.headOfGovernment')}</th>
            <td data-testid="head-of-government">{p.headOfGovernment && <Portrait name={p.headOfGovernment} small />} {p.headOfGovernment || t('politics.newGovernment')}</td>
          </tr>
          {p.party && (
            <tr>
              <th>{t('politics.party')}</th>
              <td>{p.party}</td>
            </tr>
          )}
          {election && (
            <tr>
              <th>{t('politics.nextElection')}</th>
              <td>{`${election.day}.${election.month}.${election.year}`}</td>
            </tr>
          )}
        </tbody>
      </table>
      {overlord && <p className="hint">{t('politics.overlord', { name: overlord })}</p>}
      <h2 title={t('politics.popularityWhy', { win: pct(rules.popularity.electionWinMilli), takeover: pct(rules.popularity.takeoverMinPopularityMilli), stability: pct(rules.popularity.takeoverMaxStabilityMilli) })}>{t('politics.popularity')}</h2>
      <PopularityBar popularity={p.popularity} />
      <ul className="legend-inline">
        {rules.ideologies.map((i) => (
          <li key={i}><span className="dot" style={{ background: `rgb(${IDEOLOGY_COLOURS[i]!.join(',')})` }} /> {ideologyName(i)} {pct(p.popularity[i] ?? 0)}%</li>
        ))}
      </ul>
      <table className="ledger plain">
        <tbody>
          <tr title={`${t('politics.mandateWhy', { cap: num(rules.mandate.capMilli) })}\n${explain(gain, 'mandate')}`}>
            <th>{t('politics.mandate')}</th>
            <td data-testid="mandate">{t('politics.mandateValue', { value: num(country.mandateMilli), gain: num(gain.totalMilli) })}</td>
          </tr>
          <tr title={`${t('politics.stabilityWhy')}\n${explain(stability, 'percent')}`}>
            <th>{t('politics.stability')}</th>
            <td data-testid="stability">{pct(stability.totalMilli)}%</td>
          </tr>
          <tr title={`${t('politics.warSupportWhy')}\n${explain(warSupport, 'percent')}`}>
            <th>{t('politics.warSupport')}</th>
            <td data-testid="war-support">{pct(warSupport.totalMilli)}%</td>
          </tr>
          <tr title={t('politics.recruitableWhy', { share: pct(recruitableMilli(state, rules, player)), people: p.populationThousands.toLocaleString(locale()) })}>
            <th>{t('politics.recruitable')}</th>
            <td>{t('politics.recruitableValue', { n: recruitableThousands(state, rules, player).toLocaleString(locale()) })}</td>
          </tr>
        </tbody>
      </table>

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
